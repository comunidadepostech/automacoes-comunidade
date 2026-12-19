import { z } from 'zod';

export const TIMEZONE = 'America/Sao_Paulo';
export const UTC_OFFSET = '-03:00';

export const TIPOS_EVENTO = ['Live', 'Grupo de estudos', 'Mentoria', 'Hackaton'] as const;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

const TEMA_MAX = 90;

// Mesma regex do fluxo n8n, aplicada a cada e-mail individualmente.
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const email = z.string({ error: 'obrigatório' }).trim().regex(EMAIL_RE, 'e-mail inválido');

/** Separa "a@x.com, b@y.com; c@z.com" (vírgula, ponto e vírgula, espaço ou quebra de linha). */
const separarEmails = (s: string) =>
    s
        .split(/[,;\s]+/)
        .map((e) => e.trim())
        .filter(Boolean);

/** Um ou mais e-mails. */
const emailList = z
    .string({ error: 'obrigatório' })
    .transform(separarEmails)
    .pipe(z.array(email).min(1, 'informe ao menos um e-mail'));

/** Zero ou mais e-mails (campo pode vir vazio ou nem vir). */
const optionalEmailList = z
    .string()
    .optional()
    .transform((s) => (s ? separarEmails(s) : []))
    .pipe(z.array(email));

const twoDigits = (label: string, max: number) =>
    z
        .string({ error: 'obrigatório' })
        .trim()
        .regex(/^\d{1,2}$/, `${label} deve ser numérico`)
        .refine((v) => Number(v) >= 1 && Number(v) <= max, `${label} fora do intervalo`)
        .transform((v) => v.padStart(2, '0'));

const hora = z
    .string({ error: 'obrigatório' })
    .trim()
    .regex(/^\d{1,2}:\d{2}$/, 'use o formato HH:mm')
    .transform((v) => v.padStart(5, '0'))
    .refine((v) => {
        const [h, m] = v.split(':').map(Number);
        return h! <= 23 && m! <= 59;
    }, 'horário inválido');

const optionalText = z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined));

export const toIso = (data: string, hhmm: string) => `${data}T${hhmm}:00.000${UTC_OFFSET}`;

/**
 * Constrói o schema de entrada. `now` é injetável para testes.
 * Regras (na mesma ordem do fluxo n8n):
 *  - tema não vazio e com até 90 caracteres
 *  - início antes do fim, e início no futuro
 *  - tipo_evento ∈ TIPOS_EVENTO
 *  - email_host: um ou mais e-mails; email_convidado: zero ou mais; coordenador e turma: um e-mail
 */
export function makeCadastroSchema(now: () => Date = () => new Date()) {
    return z
        .object({
            fase: optionalText,
            tema: z
                .string({ error: 'obrigatório' })
                .trim()
                .min(1, 'tema não pode ser vazio')
                .max(TEMA_MAX, `tema deve ter no máximo ${TEMA_MAX} caracteres`),
            tipo_evento: z.enum(TIPOS_EVENTO, {
                error: `tipo_evento deve ser um de: ${TIPOS_EVENTO.join(', ')}`,
            }),
            email_host: emailList,
            email_convidado: optionalEmailList,
            email_coordenador: email,
            email_turma: email,
            turma: z.string({ error: 'obrigatório' }).trim().min(1, 'turma não pode ser vazia'),
            link_do_zoom: optionalText.pipe(z.url('link_do_zoom deve ser uma URL').optional()),
            ano: z
                .string({ error: 'obrigatório' })
                .trim()
                .regex(/^\d{4}$/, 'ano deve ter 4 dígitos'),
            mes: twoDigits('mês', 12),
            dia: twoDigits('dia', 31),
            hora_inicio: hora,
            hora_fim: hora,
        })
        .superRefine((v, ctx) => {
            // Rejeita datas inexistentes (ex.: 31/02), que o n8n deixaria passar como "Invalid Date".
            const d = new Date(Date.UTC(Number(v.ano), Number(v.mes) - 1, Number(v.dia)));
            if (d.getUTCMonth() !== Number(v.mes) - 1 || d.getUTCDate() !== Number(v.dia)) {
                ctx.addIssue({ code: 'custom', path: ['dia'], message: 'data inexistente' });
                return;
            }
            const data = `${v.ano}-${v.mes}-${v.dia}`;
            const inicio = new Date(toIso(data, v.hora_inicio));
            const fim = new Date(toIso(data, v.hora_fim));
            if (inicio >= fim) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['hora_fim'],
                    message: 'hora_fim deve ser depois de hora_inicio',
                });
            }
            if (inicio <= now()) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['hora_inicio'],
                    message: 'o evento precisa começar no futuro',
                });
            }
        })
        .transform((v) => {
            const data = `${v.ano}-${v.mes}-${v.dia}`;
            const isoInicio = toIso(data, v.hora_inicio);
            const isoFim = toIso(data, v.hora_fim);
            return {
                fase: v.fase,
                tema: v.tema,
                tipoEvento: v.tipo_evento,
                emailsHost: v.email_host,
                emailsConvidados: v.email_convidado,
                emailCoordenador: v.email_coordenador,
                emailTurma: v.email_turma,
                turma: v.turma,
                linkZoom: v.link_do_zoom,
                data,
                horaInicio: v.hora_inicio,
                horaFim: v.hora_fim,
                isoInicio,
                isoFim,
                duracaoMinutos: (new Date(isoFim).getTime() - new Date(isoInicio).getTime()) / 60_000,
            };
        });
}

export type LiveInput = z.output<ReturnType<typeof makeCadastroSchema>>;
