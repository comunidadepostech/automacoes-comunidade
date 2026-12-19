import { z } from 'zod';

const lista = (v: string) => v.split(/[,;\s]+/).filter(Boolean);

const EnvSchema = z.object({
    // Gerenciador de credenciais (serviço `credenciais`)
    CREDENCIAIS_URL: z.url().default('http://credenciais:3101'),
    CREDENCIAIS_TOKEN: z.string().min(16, 'precisa ter ao menos 16 caracteres'),

    /** Exigido nas rotas /previa e /enviar (`Authorization: Bearer` ou `?token=`). */
    NPS_TOKEN: z.string().min(16, 'precisa ter ao menos 16 caracteres'),

    /** ID ou URL da planilha de respostas da enquete. */
    NPS_PLANILHA: z
        .string()
        .trim()
        .min(1)
        .transform((v) => v.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] ?? v),
    /** Intervalo A1; sem nome de aba, usa a primeira aba. */
    NPS_INTERVALO: z.string().trim().min(1).default('A:AZ'),
    NPS_DESTINATARIOS: z
        .string()
        .transform(lista)
        .pipe(z.array(z.email('NPS_DESTINATARIOS tem um e-mail inválido')).min(1, 'informe ao menos um e-mail')),
    /** Em cópia (CC) do relatório; opcional. */
    NPS_COPIA: z
        .string()
        .default('')
        .transform(lista)
        .pipe(z.array(z.email('NPS_COPIA tem um e-mail inválido'))),
    NPS_DIAS: z
        .string()
        .default('5,22')
        .transform((v) => lista(v).map(Number))
        .pipe(z.array(z.number().int().min(1).max(28, 'use dias de 1 a 28 (existem em todo mês)')).min(1)),
    NPS_HORA: z
        .string()
        .trim()
        .default('08:00')
        .refine((v) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(v), 'use HH:mm'),
    NPS_PERIODO_DIAS: z.coerce.number().int().min(1).max(366).default(15),
    NPS_ESTADO_PATH: z.string().min(1).default('/data/nps-estado.json'),

    PORT: z.coerce.number().int().default(3200),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
    const parsed = EnvSchema.safeParse(source);
    if (!parsed.success) {
        const campos = parsed.error.issues.map((i) => `${i.path.join('.')} (${i.message})`).join(', ');
        throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${campos}`);
    }
    return parsed.data;
}
