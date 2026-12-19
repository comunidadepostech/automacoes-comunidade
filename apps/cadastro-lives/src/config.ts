import { z } from 'zod';

const EnvSchema = z.object({
    /** Segredo que o chamador envia em `token` (query) ou `Authorization: Bearer`. */
    CADASTRO_TOKEN: z.string().min(16, 'CADASTRO_TOKEN precisa ter ao menos 16 caracteres'),

    // Gerenciador de credenciais (serviço `credenciais`): entrega os tokens do Google e do Zoom
    CREDENCIAIS_URL: z.url().default('http://credenciais:3101'),
    CREDENCIAIS_TOKEN: z.string().min(16, 'precisa ter ao menos 16 caracteres'),
    /** Página pública do gerenciador, citada quando falta conectar alguma conta. */
    CREDENCIAIS_PAGINA: z.url().optional(),

    GOOGLE_CALENDAR_ID: z.string().min(1).default('comunidade.postech@gmail.com'),

    /** E-mail sempre convidado para o evento do calendário. */
    COMUNIDADE_EMAIL: z.email().default('comunidade.postech@fiap.com.br'),

    // Bot do Discord
    DISCORD_BOT_URL: z.url(),
    DISCORD_BOT_TOKEN: z.string().min(1),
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
