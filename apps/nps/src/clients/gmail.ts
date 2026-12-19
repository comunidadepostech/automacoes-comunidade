import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { request, type FetchFn } from '@comunidade/shared/http';

export interface EmailAttachment {
    filename: string;
    contentType: string;
    content: string | Uint8Array;
}

export interface SendEmailInput {
    to: string[];
    /** Em cópia (CC). */
    cc?: string[];
    subject: string;
    html: string;
    attachments?: EmailAttachment[];
}

export interface GmailClient {
    /** Envia pela conta Google conectada (o remetente é a própria conta). */
    send(input: SendEmailInput): Promise<{ id: string }>;
}

const SendResponse = z.object({ id: z.string() });

const b64 = (data: string | Uint8Array) => Buffer.from(data).toString('base64');
/** Base64 quebrado em linhas de 76 caracteres (RFC 2045). */
const b64Lines = (data: string | Uint8Array) => b64(data).replace(/.{1,76}/g, '$&\r\n');
/** Cabeçalho com acentos (RFC 2047). */
const encodeHeader = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`);
const semQuebra = (value: string) => value.replace(/[\r\n]+/g, ' ');

export function buildMimeMessage(input: SendEmailInput): string {
    const boundary = `=_cadastro_${randomBytes(12).toString('hex')}`;
    const parts = [
        `--${boundary}`,
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64Lines(input.html),
    ];
    for (const a of input.attachments ?? []) {
        const filename = semQuebra(a.filename).replace(/"/g, '');
        parts.push(
            `--${boundary}`,
            `Content-Type: ${a.contentType}; name="${encodeHeader(filename)}"`,
            `Content-Disposition: attachment; filename="${encodeHeader(filename)}"`,
            'Content-Transfer-Encoding: base64',
            '',
            b64Lines(a.content),
        );
    }
    parts.push(`--${boundary}--`, '');
    return [
        `To: ${input.to.map(semQuebra).join(', ')}`,
        ...(input.cc?.length ? [`Cc: ${input.cc.map(semQuebra).join(', ')}`] : []),
        `Subject: ${encodeHeader(semQuebra(input.subject))}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        '',
        parts.join('\r\n'),
    ].join('\r\n');
}

export function createGmailClient(
    cfg: { authorized: (call: (token: string) => Promise<Response>) => Promise<Response> },
    fetchImpl: FetchFn = fetch,
): GmailClient {
    return {
        async send(input) {
            const mime = buildMimeMessage(input);
            // Endpoint de upload: aceita a mensagem RFC 822 crua, sem o limite do corpo JSON.
            const res = await cfg.authorized((token) =>
                request(
                    fetchImpl,
                    'gmail',
                    'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
                    {
                        method: 'POST',
                        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'message/rfc822' },
                        body: mime,
                    },
                    30_000,
                ),
            );
            return SendResponse.parse(await res.json());
        },
    };
}
