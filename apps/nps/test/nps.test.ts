import { describe, expect, mock, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerCarimbo, lerRespostas } from '../src/dados';
import { gerarDashboard, gerarEmail, preencher, resumirPeriodo } from '../src/relatorio';
import { createNpsService, ultimoAgendamento, type NpsConfig } from '../src/servico';
import type { CellValue } from '../src/clients/googleSheets';
import type { SendEmailInput } from '../src/clients/gmail';

/** Serial do Sheets para um horário de Brasília. */
const serial = (isoLocal: string) => Date.parse(`${isoLocal}Z`) / 86_400_000 + 25569;

const PERGUNTAS = [
    'Como você avalia a qualidade geral da live?',
    'Quão eficaz foi o uso de materiais e recursos de apoio?',
    'O quão provável você recomendaria para um amigo?',
];
const planilha = (): CellValue[][] => [
    [
        'Carimbo de data/hora',
        'Curso',
        'Turma',
        'Nome da live',
        ...PERGUNTAS,
        'Comentários',
        'Deseja contato da coordenação?',
    ],
    [serial('2026-10-30T19:30:00'), 'Software Architecture', '12soat', 'Live de DDD', 10, 9, 10, 'Ótima!', 'Não'],
    [
        serial('2026-11-01T21:00:00'),
        'Software Architecture',
        '12SOAT',
        'Live de DDD',
        6,
        5,
        '4',
        '<script>alert(1)</script>',
        '',
    ],
    [serial('2026-11-02T10:15:00'), 'Data Analytics', '10DTAT', 'SQL', 8, 8, 9, '', 'Sim, joao@x.com'],
    ['', '', '', '', '', '', '', '', ''],
    [serial('2026-11-02T11:00:00'), 'Data Analytics', '10DTAT', 'sem notas', '', '', '', '', ''],
];

describe('leitura da planilha', () => {
    test('identifica colunas pelo cabeçalho e as notas pelo conteúdo', () => {
        const dados = lerRespostas(planilha());
        expect(dados.perguntas).toEqual(PERGUNTAS);
        expect(dados.respostas).toHaveLength(3);
        const [maisRecente, , maisAntiga] = dados.respostas;
        expect(maisRecente).toMatchObject({
            id: 3,
            curso: 'Data Analytics',
            turma: '10DTAT',
            live: 'SQL',
            notas: [8, 8, 9],
            mediaNota: 8.3,
            contatoCoordenacao: 'Sim, joao@x.com',
            dataFormatted: '02/11/2026 10:15',
        });
        expect(maisAntiga).toMatchObject({ id: 1, turma: '12SOAT', comentario: 'Ótima!' });
        expect(dados.respostas[1]!.notas).toEqual([6, 5, 4]);
        expect(dados.cursos).toEqual(['Data Analytics', 'Software Architecture']);
        expect(dados.turmas).toEqual([
            { curso: 'Data Analytics', turma: '10DTAT' },
            { curso: 'Software Architecture', turma: '12SOAT' },
        ]);
    });

    test('carimbo: serial do Sheets e texto dd/mm/aaaa são horário de Brasília', () => {
        expect(new Date(lerCarimbo(serial('2026-10-21T21:14:27'))!).toISOString()).toBe('2026-10-22T00:14:27.000Z');
        expect(new Date(lerCarimbo('21/10/2026 21:14:27')!).toISOString()).toBe('2026-10-22T00:14:27.000Z');
        expect(lerCarimbo('ontem')).toBeUndefined();
    });
});

describe('relatório', () => {
    const dados = lerRespostas(planilha());
    const agora = new Date('2026-11-05T11:00:00.000Z');

    test('resumo do período usa o NPS sobre todas as notas', () => {
        const r = resumirPeriodo(dados, new Date(agora.getTime() - 15 * 86_400_000), agora);
        // notas: 10,9,10 | 6,5,4 | 8,8,9 → 4 promotores, 2 passivos, 3 detratores (de 9)
        expect(r).toMatchObject({
            respostas: 3,
            promotores: 4,
            passivos: 2,
            detratores: 3,
            nps: 11.1,
            media: 7.7,
            comentarios: 2,
        });
        expect(r.turmas.map((t) => t.turma)).toEqual(['10DTAT', '12SOAT']);
        const email = gerarEmail(r);
        expect(email).toContain('21/10/2026 a 05/11/2026');
        expect(email).toContain('12SOAT');
    });

    test('dashboard embute os dados sem permitir fechar o <script>', () => {
        const html = gerarDashboard(dados, { agora });
        expect(html).not.toContain('__ALL_DATA__');
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('\\u003cscript>alert(1)\\u003c/script>');
        expect(html).toContain('id="filterDataInicio" value="2026-10-21"');
        expect(html).toContain('id="filterDataFim" value="2026-11-05"');
        expect(html).toContain('Gerado em 05/11/2026 08:00');
    });
});

describe('preencher (substituição dos marcadores)', () => {
    test('faz uma única passada: um valor inserido não é reescaneado', () => {
        const html = preencher('<a>__A__</a><b>__B__</b><c>__XYZ__</c>', { A: '__B__', B: '"x"' });
        expect(html).toBe('<a>__B__</a><b>"x"</b><c>__XYZ__</c>'); // __B__ vindo de A fica literal; marcador sem valor é mantido
    });

    test("não interpreta '$&' nem prototype keys", () => {
        expect(preencher('__A__ __constructor__ __TOSTRING__', { A: '$& $1' })).toBe(
            '$& $1 __constructor__ __TOSTRING__',
        );
    });

    test('comentário com marcadores não injeta código no dashboard', () => {
        const hostil = {
            ...lerRespostas(planilha()),
        };
        hostil.respostas = hostil.respostas.map((r, i) =>
            i === 0 ? { ...r, comentario: 'x __ALL_CURSOS__ __ALL_TURMAS__ __GERADO_EM__ "};alert(1);//' } : r,
        );
        hostil.cursos = ['"];alert(2);//'];
        const html = gerarDashboard(hostil, { agora: new Date('2026-11-05T11:00:00.000Z') });
        // os marcadores digitados pelo respondente continuam texto (com "_" escapado), nada foi expandido dentro dos dados
        expect(html).not.toContain('__ALL_CURSOS__ __ALL_TURMAS__');
        expect(/(^|[^\\])"\};alert\(1\)/.test(html)).toBe(false); // nenhuma aspa sem escape antes do payload
        expect(html).toContain('\\u005f\\u005fALL\\u005fCURSOS');
        // as aspas do curso hostil continuam escapadas no JSON
        expect(/(^|[^\\])"\];alert\(2\)/.test(html)).toBe(false);
        expect(html).toContain('\\"];alert(2);//');
    });
});

describe('agendamento', () => {
    test('acha o último dia 5 ou 22 cujo horário já passou (Brasília)', () => {
        const at = (iso: string) => ultimoAgendamento(new Date(iso), [5, 22], '08:00');
        expect(at('2026-11-05T11:00:00.000Z')?.chave).toBe('2026-11-05'); // 08:00 BRT
        expect(at('2026-11-05T10:59:00.000Z')?.chave).toBe('2026-10-22'); // 07:59 BRT
        expect(at('2026-11-21T12:00:00.000Z')?.chave).toBe('2026-11-05');
        expect(at('2027-01-03T12:00:00.000Z')?.chave).toBe('2026-12-22');
    });

    const setupServico = async (agoraIso: string, googleOk = true) => {
        const dir = await mkdtemp(join(tmpdir(), 'nps-'));
        let agora = new Date(agoraIso);
        const enviados: SendEmailInput[] = [];
        const config: NpsConfig = {
            spreadsheetId: 'planilha',
            intervalo: 'A:AZ',
            destinatarios: ['coord@fiap.com.br', 'outra@fiap.com.br'],
            copia: ['copia@fiap.com.br'],
            dias: [5, 22],
            hora: '08:00',
            estadoPath: join(dir, 'estado.json'),
            diasPeriodo: 15,
        };
        const servico = createNpsService({
            config,
            sheets: { getValues: mock(async () => planilha()) },
            gmail: {
                send: mock(async (input: SendEmailInput) => {
                    enviados.push(input);
                    return { id: `msg-${enviados.length}` };
                }),
            },
            googlePronto: async () => googleOk,
            logger: { info: () => {}, warn: () => {}, error: () => {} },
            now: () => agora,
        });
        return {
            dir,
            servico,
            enviados,
            config,
            avancar: (iso: string) => {
                agora = new Date(iso);
            },
        };
    };

    test('envia uma única vez por data agendada, com o dashboard em anexo', async () => {
        const { dir, servico, enviados, config, avancar } = await setupServico('2026-11-05T10:00:00.000Z');
        try {
            await servico.verificarAgendamento(); // 07:00: dia 22/10 já passou há mais de 3 dias → não envia atrasado
            expect(enviados).toHaveLength(0);

            avancar('2026-11-05T11:05:00.000Z');
            await servico.verificarAgendamento();
            await servico.verificarAgendamento();
            expect(enviados).toHaveLength(1);
            expect(enviados[0]!.to).toEqual(config.destinatarios);
            expect(enviados[0]!.cc).toEqual(config.copia);
            expect(enviados[0]!.subject).toBe('Relatório de NPS das lives · 21/10/2026 a 05/11/2026');
            expect(enviados[0]!.attachments![0]!.filename).toBe('relatorio_nps_dashboard_2026-11-05.html');
            expect(JSON.parse(await readFile(config.estadoPath, 'utf8')).ultimoEnvio).toBe('2026-11-05');

            avancar('2026-11-22T11:01:00.000Z');
            await servico.verificarAgendamento();
            expect(enviados).toHaveLength(2);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test('se o serviço estava fora do ar no horário, envia atrasado (até 3 dias)', async () => {
        const { dir, servico, enviados } = await setupServico('2026-11-07T15:00:00.000Z');
        try {
            await servico.verificarAgendamento();
            expect(enviados).toHaveLength(1);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test('aguarda a conta Google estar conectada', async () => {
        const { dir, servico, enviados } = await setupServico('2026-11-05T11:05:00.000Z', false);
        try {
            await servico.verificarAgendamento();
            expect(enviados).toHaveLength(0);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test('a cópia sai em Cc e quem já está em Para não entra de novo em cópia', async () => {
        const { dir, servico, enviados } = await setupServico('2026-11-05T11:05:00.000Z');
        try {
            const r = await servico.enviar(['a@fiap.com.br', 'b@fiap.com.br'], ['b@fiap.com.br', 'c@fiap.com.br']);
            expect(enviados[0]).toMatchObject({ to: ['a@fiap.com.br', 'b@fiap.com.br'], cc: ['c@fiap.com.br'] });
            expect(r).toMatchObject({ destinatarios: ['a@fiap.com.br', 'b@fiap.com.br'], copia: ['c@fiap.com.br'] });
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    test('envio manual para outro destinatário não marca o agendamento', async () => {
        const { dir, servico, enviados, config } = await setupServico('2026-11-05T11:05:00.000Z');
        try {
            const r = await servico.enviar(['teste@fiap.com.br']);
            expect(r).toMatchObject({ destinatarios: ['teste@fiap.com.br'], respostas: 3 });
            expect(enviados[0]!.to).toEqual(['teste@fiap.com.br']);
            await expect(readFile(config.estadoPath, 'utf8')).rejects.toThrow();
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
