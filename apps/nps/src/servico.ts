import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { GmailClient } from './clients/gmail';
import type { SheetsClient } from './clients/googleSheets';
import { descrever } from '@comunidade/shared/errors';
import { lerRespostas, type DadosNps } from './dados';
import { gerarDashboard, gerarEmail, periodoTexto, resumirPeriodo, type ResumoPeriodo } from './relatorio';

export interface NpsConfig {
    spreadsheetId: string;
    /** Intervalo A1; sem nome de aba usa a primeira aba. */
    intervalo: string;
    destinatarios: string[];
    /** Em cópia (CC) do relatório. */
    copia?: string[];
    /** Dias do mês em que o relatório sai (ex.: [5, 22]). */
    dias: number[];
    /** Horário de envio, "HH:mm" em Brasília. */
    hora: string;
    /** Arquivo onde fica registrado o último envio automático. */
    estadoPath: string;
    /** Período padrão do dashboard e do resumo do e-mail. */
    diasPeriodo: number;
}

export interface RelatorioGerado {
    dados: DadosNps;
    resumo: ResumoPeriodo;
    html: string;
    nomeArquivo: string;
}

const DIA_MS = 86_400_000;
const OFFSET_BRASILIA_MS = 3 * 60 * 60 * 1000;
/** Se o serviço ficou fora do ar no horário, ainda envia o relatório atrasado até este limite. */
const ATRASO_MAXIMO_MS = 3 * DIA_MS;
/** Depois de uma falha, espera antes de tentar de novo (evita repetir o erro a cada verificação). */
const ESPERA_APOS_FALHA_MS = 60 * 60 * 1000;

/**
 * Último horário agendado que já passou (dia ∈ `dias`, às `hora`, em Brasília), ou undefined se
 * nenhum caiu nos últimos ~2 meses.
 */
export function ultimoAgendamento(
    agora: Date,
    dias: number[],
    hora: string,
): { chave: string; quando: Date } | undefined {
    const [h, m] = hora.split(':').map(Number);
    const local = new Date(agora.getTime() - OFFSET_BRASILIA_MS); // relógio de Brasília em campos UTC
    for (let back = 0; back < 62; back++) {
        const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back));
        if (!dias.includes(d.getUTCDate())) continue;
        const quando = new Date(
            Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m) + OFFSET_BRASILIA_MS,
        );
        if (quando > agora) continue;
        return { chave: d.toISOString().slice(0, 10), quando };
    }
    return undefined;
}

async function lerEstado(path: string): Promise<{ ultimoEnvio?: string }> {
    try {
        return JSON.parse(await readFile(path, 'utf8'));
    } catch (err) {
        if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return {};
        throw err;
    }
}

async function salvarEstado(path: string, estado: { ultimoEnvio: string; enviadoEm: string }) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(tmp, JSON.stringify(estado, null, 2), { mode: 0o600 });
    await rename(tmp, path);
}

export function createNpsService(opts: {
    config: NpsConfig;
    sheets: SheetsClient;
    gmail: GmailClient;
    /** Só envia automaticamente se a conta Google estiver conectada com Planilhas e Gmail. */
    googlePronto: () => Promise<boolean>;
    logger?: Pick<Console, 'info' | 'warn' | 'error'>;
    now?: () => Date;
}) {
    const { config } = opts;
    const log = opts.logger ?? console;
    const now = opts.now ?? (() => new Date());
    let enviando: Promise<unknown> | undefined;
    let proximaTentativa = 0;

    async function gerar(): Promise<RelatorioGerado> {
        const agora = now();
        const linhas = await opts.sheets.getValues(config.spreadsheetId, config.intervalo);
        const dados = lerRespostas(linhas);
        const resumo = resumirPeriodo(dados, new Date(agora.getTime() - config.diasPeriodo * DIA_MS), agora);
        const html = gerarDashboard(dados, { agora, diasPadrao: config.diasPeriodo });
        const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
        return { dados, resumo, html, nomeArquivo: `relatorio_nps_dashboard_${dia}.html` };
    }

    /**
     * Envia uma mensagem com `para` em "Para" e `copia` em "Cc". Quem já está em "Para" não
     * entra de novo em cópia.
     */
    async function enviar(para: string[] = config.destinatarios, copia: string[] = config.copia ?? []) {
        const relatorio = await gerar();
        const cc = copia.filter((e) => !para.includes(e));
        const { id } = await opts.gmail.send({
            to: para,
            cc,
            subject: `Relatório de NPS das lives · ${periodoTexto(relatorio.resumo)}`,
            html: gerarEmail(relatorio.resumo),
            attachments: [
                { filename: relatorio.nomeArquivo, contentType: 'text/html; charset=UTF-8', content: relatorio.html },
            ],
        });
        log.info(
            `NPS: relatório enviado (${relatorio.dados.respostas.length} respostas na planilha, ${relatorio.resumo.respostas} no período).`,
        );
        return {
            mensagemId: id,
            destinatarios: para,
            copia: cc,
            respostas: relatorio.dados.respostas.length,
            noPeriodo: relatorio.resumo.respostas,
        };
    }

    /** Verificação periódica: envia se um horário agendado passou e ainda não foi atendido. */
    async function verificarAgendamento() {
        if (enviando) return;
        const agora = now();
        const slot = ultimoAgendamento(agora, config.dias, config.hora);
        if (!slot || agora.getTime() - slot.quando.getTime() > ATRASO_MAXIMO_MS) return;
        if (agora.getTime() < proximaTentativa) return;
        const estado = await lerEstado(config.estadoPath);
        if (estado.ultimoEnvio === slot.chave) return;
        if (!(await opts.googlePronto())) {
            log.warn('NPS: envio agendado aguardando a conta Google ser conectada.');
            return;
        }
        enviando = (async () => {
            try {
                await enviar();
                await salvarEstado(config.estadoPath, { ultimoEnvio: slot.chave, enviadoEm: now().toISOString() });
            } catch (err) {
                proximaTentativa = now().getTime() + ESPERA_APOS_FALHA_MS;
                log.error(`NPS: falha no envio agendado de ${slot.chave}; nova tentativa em 1 h: ${descrever(err)}`);
            } finally {
                enviando = undefined;
            }
        })();
        await enviando;
    }

    return {
        gerar,
        enviar,
        verificarAgendamento,
        /** Liga o agendador (verifica a cada 5 minutos). */
        iniciar() {
            const tick = () =>
                verificarAgendamento().catch((err) => log.error(`NPS: erro no agendador: ${descrever(err)}`));
            setTimeout(tick, 30_000).unref();
            setInterval(tick, 5 * 60 * 1000).unref();
            log.info('NPS: relatório agendado conforme NPS_DIAS e NPS_HORA (Brasília).');
        },
    };
}

export type NpsService = ReturnType<typeof createNpsService>;
