import { z } from 'zod';
import { request, type FetchFn } from '@comunidade/shared/http';

export type CellValue = string | number | boolean | null;

export interface SheetsClient {
    /**
     * Lê um intervalo como valores brutos: números como número e datas como "serial" do Sheets
     * (dias desde 30/12/1899, no fuso da planilha).
     */
    getValues(spreadsheetId: string, range: string): Promise<CellValue[][]>;
}

const ValuesResponse = z.object({
    values: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).optional(),
});

export function createSheetsClient(
    cfg: { authorized: (call: (token: string) => Promise<Response>) => Promise<Response> },
    fetchImpl: FetchFn = fetch,
): SheetsClient {
    return {
        async getValues(spreadsheetId, range) {
            const url = new URL(
                `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
            );
            url.searchParams.set('valueRenderOption', 'UNFORMATTED_VALUE');
            url.searchParams.set('dateTimeRenderOption', 'SERIAL_NUMBER');
            url.searchParams.set('majorDimension', 'ROWS');
            const res = await cfg.authorized((token) =>
                request(
                    fetchImpl,
                    'google-sheets',
                    url.toString(),
                    {
                        headers: { Authorization: `Bearer ${token}` },
                    },
                    30_000,
                ),
            );
            return ValuesResponse.parse(await res.json()).values ?? [];
        },
    };
}
