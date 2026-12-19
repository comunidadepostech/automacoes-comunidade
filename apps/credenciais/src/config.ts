import { z } from 'zod';

const lista = z.string().transform((v) => v.split(/[,;\s]+/).filter(Boolean));

/** Escopos usados pelas automações: Agenda (cadastro de lives), Planilhas e Gmail (relatório de NPS). */
export const ESCOPOS_GOOGLE_PADRAO = [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/spreadsheets.readonly',
    'https://www.googleapis.com/auth/gmail.send',
].join(',');

const EnvSchema = z.object({
    /** Exigido no formulário de conexão da conta Google (página pública). */
    CREDENCIAIS_ADMIN_TOKEN: z.string().min(16, 'precisa ter ao menos 16 caracteres'),
    /** Exigido pelas automações na API interna (`Authorization: Bearer`). */
    CREDENCIAIS_TOKEN: z.string().min(16, 'precisa ter ao menos 16 caracteres'),

    // Google — OAuth2 com autorização feita uma vez pelo navegador
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    GOOGLE_REDIRECT_URI: z.url(),
    GOOGLE_TOKEN_PATH: z.string().min(1).default('/data/google-oauth/refresh-token'),
    /** Escopos pedidos no login e exigidos para a conta aparecer como conectada. */
    GOOGLE_ESCOPOS: lista.default(ESCOPOS_GOOGLE_PADRAO.split(',')).pipe(z.array(z.url()).min(1)),

    // Zoom — app Server-to-Server OAuth
    ZOOM_ACCOUNT_ID: z.string().min(1),
    ZOOM_CLIENT_ID: z.string().min(1),
    ZOOM_CLIENT_SECRET: z.string().min(1),

    /** Página de status e login (exposta pelo túnel). */
    PORT: z.coerce.number().int().default(3100),
    /** API de tokens para as automações (só na rede interna do Compose). */
    API_PORT: z.coerce.number().int().default(3101),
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
