import { describe, expect, test } from 'bun:test';
import { makeCadastroSchema } from '../src/schema';
import { NOW, validParams } from './helpers';

const schema = makeCadastroSchema(() => NOW);
const issuesOf = (p: Record<string, string>) => {
    const r = schema.safeParse(p);
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('schema de cadastro', () => {
    test('aceita entrada válida e calcula datas/duração', () => {
        const r = schema.parse(validParams());
        expect(r.isoInicio).toBe('2026-11-10T19:00:00.000-03:00');
        expect(r.isoFim).toBe('2026-11-10T20:30:00.000-03:00');
        expect(r.duracaoMinutos).toBe(90);
        expect(r.emailsHost).toEqual(['host@fiap.com.br', 'cohost@fiap.com.br']);
        expect(r.linkZoom).toBeUndefined();
    });

    test('normaliza dia, mês e hora sem zero à esquerda', () => {
        const r = schema.parse(validParams({ mes: '12', dia: '5', hora_inicio: '9:00', hora_fim: '10:00' }));
        expect(r.isoInicio).toBe('2026-12-05T09:00:00.000-03:00');
    });

    test('tema vazio ou com mais de 90 caracteres', () => {
        expect(issuesOf(validParams({ tema: '   ' }))).toContain('tema');
        expect(issuesOf(validParams({ tema: 'a'.repeat(91) }))).toContain('tema');
        expect(issuesOf(validParams({ tema: 'a'.repeat(90) }))).toEqual([]);
    });

    test('fim precisa ser depois do início', () => {
        expect(issuesOf(validParams({ hora_fim: '19:00' }))).toContain('hora_fim');
        expect(issuesOf(validParams({ hora_fim: '18:00' }))).toContain('hora_fim');
    });

    test('evento no passado é rejeitado', () => {
        expect(issuesOf(validParams({ dia: '3', hora_inicio: '11:00', hora_fim: '13:00' }))).toContain('hora_inicio');
    });

    test('data inexistente é rejeitada', () => {
        expect(issuesOf(validParams({ mes: '2', dia: '31' }))).toContain('dia');
    });

    test('tipo de evento fora da lista', () => {
        expect(issuesOf(validParams({ tipo_evento: 'Workshop' }))).toContain('tipo_evento');
        expect(issuesOf(validParams({ tipo_evento: 'live' }))).toContain('tipo_evento'); // case-sensitive como no n8n
    });

    test('e-mails: listas para host/convidado, único para coordenador/turma', () => {
        expect(issuesOf(validParams({ email_host: 'a@b.com,nao-e-email' }))).toContain('email_host.1');
        expect(issuesOf(validParams({ email_host: '' }))).toContain('email_host');
        expect(issuesOf(validParams({ email_convidado: 'a@b.com; nao-e-email' }))).toContain('email_convidado.1');
        expect(issuesOf(validParams({ email_coordenador: 'a@b.com, c@d.com' }))).toContain('email_coordenador');
    });

    test('link do zoom opcional, mas precisa ser URL quando enviado', () => {
        expect(schema.parse(validParams({ link_do_zoom: '' })).linkZoom).toBeUndefined();
        expect(schema.parse(validParams({ link_do_zoom: 'https://zoom.us/j/9' })).linkZoom).toBe('https://zoom.us/j/9');
        expect(issuesOf(validParams({ link_do_zoom: 'zoom' }))).toContain('link_do_zoom');
    });
});
