import { describe, expect, test } from 'bun:test';
import { createSheetsClient } from '../src/clients/googleSheets';
import { createGmailClient } from '../src/clients/gmail';
import { createHandler } from '../src/app';
import type { NpsService } from '../src/servico';

type Call = { url: string; init?: RequestInit };
const fakeFetch = (responder: (c: Call) => Response) => {
    const calls: Call[] = [];
    const fn = async (url: string | URL | Request, init?: RequestInit) => {
        const call = { url: String(url), init };
        calls.push(call);
        return responder(call);
    };
    return { fn, calls };
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const authorized = (call: (t: string) => Promise<Response>) => call('tk');
const TOKEN = 'token-de-teste-com-tamanho-ok';

describe('sheets e gmail', () => {
    test('lê valores brutos (datas como serial)', async () => {
        const { fn, calls } = fakeFetch(() => ok({ values: [['Carimbo'], [46000.5]] }));
        const sheets = createSheetsClient({ authorized }, fn);
        expect(await sheets.getValues('planilha-id', 'Respostas!A:AZ')).toEqual([['Carimbo'], [46000.5]]);
        expect(calls[0]!.url).toContain('/spreadsheets/planilha-id/values/Respostas!A%3AAZ?');
        expect(calls[0]!.url).toContain('valueRenderOption=UNFORMATTED_VALUE');
        expect(calls[0]!.url).toContain('dateTimeRenderOption=SERIAL_NUMBER');
        expect(new Headers(calls[0]!.init!.headers).get('authorization')).toBe('Bearer tk');
    });

    test('envia e-mail MIME com anexo e assunto acentuado', async () => {
        const { fn, calls } = fakeFetch(() => ok({ id: 'msg-1' }));
        const gmail = createGmailClient({ authorized }, fn);
        expect(
            await gmail.send({
                to: ['a@b.com', 'c@d.com'],
                subject: 'Relatório de NPS',
                html: '<p>olá</p>',
                attachments: [
                    { filename: 'relatorio.html', contentType: 'text/html; charset=UTF-8', content: '<h1>ç</h1>' },
                ],
            }),
        ).toEqual({ id: 'msg-1' });
        expect(calls[0]!.url).toBe(
            'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
        );
        const mime = String(calls[0]!.init!.body);
        expect(mime).toContain('To: a@b.com, c@d.com');
        expect(mime).not.toContain('Cc:');
        expect(mime).toContain(`Subject: =?UTF-8?B?${Buffer.from('Relatório de NPS').toString('base64')}?=`);
        expect(mime).toContain('Content-Disposition: attachment; filename="relatorio.html"');
        expect(mime).toContain(Buffer.from('<h1>ç</h1>').toString('base64'));
    });
});

describe('rotas administrativas', () => {
    const nps = {
        gerar: async () => ({ html: '<h1>dashboard</h1>', resumo: {} }),
        enviar: async (para?: string[]) => ({ destinatarios: para ?? ['todos@x.com'] }),
    } as unknown as NpsService;

    test('exigem o NPS_TOKEN e a conta Google pronta', async () => {
        const pronto = { valor: false };
        const handle = createHandler({ adminToken: TOKEN, nps, googlePronto: async () => pronto.valor });
        expect((await handle(new Request('http://x/previa'))).status).toBe(401);
        expect((await handle(new Request(`http://x/previa?token=${TOKEN}`))).status).toBe(503);
        pronto.valor = true;
        const previa = await handle(new Request(`http://x/previa?token=${TOKEN}`));
        expect(await previa.text()).toBe('<h1>dashboard</h1>');
        expect((await handle(new Request(`http://x/enviar?token=${TOKEN}`))).status).toBe(405);
        const enviado = await handle(new Request(`http://x/enviar?token=${TOKEN}&para=eu@x.com`, { method: 'POST' }));
        expect(await enviado.json()).toMatchObject({ destinatarios: ['eu@x.com'] });
        expect(
            (await handle(new Request(`http://x/enviar?token=${TOKEN}&para=nao-email`, { method: 'POST' }))).status,
        ).toBe(422);
    });

    test('o painel de envio só aparece na prévia acessada localmente, com os destinatários do .env', async () => {
        const nps = {
            gerar: async () => ({ html: '<html><body><h1>dashboard</h1></body></html>', resumo: {} }),
        } as unknown as NpsService;
        const handle = createHandler({
            adminToken: TOKEN,
            nps,
            googlePronto: async () => true,
            destinatarios: ['a@fiap.com.br', 'b@fiap.com.br'],
        });
        const local = await (
            await handle(
                new Request(`http://localhost:3200/previa?token=${TOKEN}`, { headers: { host: 'localhost:3200' } }),
            )
        ).text();
        expect(local).toContain('id="nps-envio"');
        expect(local).toContain('a@fiap.com.br, b@fiap.com.br');
        expect(local).toContain('<h1>dashboard</h1>');
        const remoto = await (
            await handle(new Request(`http://x/previa?token=${TOKEN}`, { headers: { host: 'meu.dominio.com' } }))
        ).text();
        expect(remoto).not.toContain('nps-envio');

        expect(local).toContain('id="nps-copia"');
    });

    test('/enviar aceita copia e rejeita e-mail inválido em copia', async () => {
        const enviados: unknown[] = [];
        const nps = {
            enviar: async (para?: string[], copia?: string[]) => {
                enviados.push({ para, copia });
                return { destinatarios: para ?? [], copia: copia ?? [] };
            },
        } as unknown as NpsService;
        const handle = createHandler({
            adminToken: TOKEN,
            nps,
            googlePronto: async () => true,
            destinatarios: ['a@x.com'],
            copia: ['c@x.com'],
        });
        const ok1 = await handle(
            new Request(`http://x/enviar?token=${TOKEN}&para=b@x.com&copia=c@x.com,d@x.com`, { method: 'POST' }),
        );
        expect(await ok1.json()).toMatchObject({ destinatarios: ['b@x.com'], copia: ['c@x.com', 'd@x.com'] });
        // sem copia na URL, com para: não há cópia
        await handle(new Request(`http://x/enviar?token=${TOKEN}&para=b@x.com`, { method: 'POST' }));
        expect(enviados[1]).toEqual({ para: ['b@x.com'], copia: [] });
        // sem nada: padrões do .env (undefined → NpsService usa a configuração)
        await handle(new Request(`http://x/enviar?token=${TOKEN}`, { method: 'POST' }));
        expect(enviados[2]).toEqual({ para: undefined, copia: undefined });
        expect(
            (await handle(new Request(`http://x/enviar?token=${TOKEN}&copia=nao-email`, { method: 'POST' }))).status,
        ).toBe(422);
    });
});
