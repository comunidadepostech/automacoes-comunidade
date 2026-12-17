import { mock } from 'bun:test';

// config/env lê process.env na importação; os testes não dependem do .env local.
mock.module('../src/config/env', () => ({
    default: { WEBHOOK_TOKEN: 'segredo', MAX_STUDY_GROUP_NOTIFICATION_DURATION_IN_HOURS: 2 },
}));
