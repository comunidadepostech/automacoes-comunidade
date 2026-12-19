import { describe, expect, test } from 'bun:test';
import { atende, faltando } from '../src/escopos';

const G = 'https://www.googleapis.com/auth/';

describe('escopos', () => {
    test('atende ao escopo exato', () => {
        expect(atende([`${G}calendar.events`], `${G}calendar.events`)).toBe(true);
    });

    test('escopos mais amplos atendem ao exigido', () => {
        expect(atende([`${G}calendar`], `${G}calendar.events`)).toBe(true);
        expect(atende([`${G}drive`], `${G}spreadsheets.readonly`)).toBe(true);
        expect(atende(['https://mail.google.com/'], `${G}gmail.send`)).toBe(true);
    });

    test('escopo sem relação não atende', () => {
        expect(atende([`${G}gmail.send`], `${G}calendar.events`)).toBe(false);
        expect(atende([], `${G}gmail.send`)).toBe(false);
    });

    test('faltando lista só o que não é atendido', () => {
        expect(faltando([`${G}calendar`], [`${G}calendar.events`, `${G}gmail.send`])).toEqual([`${G}gmail.send`]);
        expect(faltando([], [])).toEqual([]);
    });
});
