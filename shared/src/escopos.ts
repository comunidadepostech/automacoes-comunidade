// Escopos do Google mais amplos que também atendem a um escopo exigido
// (ex.: quem autorizou "spreadsheets" também pode só ler planilhas).
const G = 'https://www.googleapis.com/auth/';
const EQUIVALENTES: Record<string, string[]> = {
    [`${G}calendar.events`]: [`${G}calendar`],
    [`${G}spreadsheets.readonly`]: [`${G}spreadsheets`, `${G}drive`, `${G}drive.readonly`],
    [`${G}gmail.send`]: [`${G}gmail.compose`, `${G}gmail.modify`, 'https://mail.google.com/'],
};

/** O conjunto de escopos concedidos atende ao escopo exigido? */
export const atende = (concedidos: string[], exigido: string) =>
    concedidos.includes(exigido) || (EQUIVALENTES[exigido] ?? []).some((e) => concedidos.includes(e));

export const faltando = (concedidos: string[], exigidos: string[]) => exigidos.filter((e) => !atende(concedidos, e));
