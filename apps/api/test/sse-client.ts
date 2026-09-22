export interface ParsedSseEvent {
  id?: string;
  event?: string;
  data?: string;
}

/** Parser mínimo do formato `text/event-stream` — só o que os testes precisam (id/event/data). */
function parseBlock(raw: string): ParsedSseEvent {
  const parsed: ParsedSseEvent = {};
  for (const line of raw.split('\n')) {
    if (line.startsWith('id:')) parsed.id = line.slice(3).trim();
    else if (line.startsWith('event:')) parsed.event = line.slice(6).trim();
    else if (line.startsWith('data:')) parsed.data = line.slice(5).trim();
  }
  return parsed;
}

/**
 * Lê uma resposta `text/event-stream` sem depender de `EventSource` (API de
 * navegador, não existe no Node). Mantém UM reader vivo pra chamada de
 * `read()` de novo mais tarde na mesma resposta — `ReadableStream.getReader()`
 * só pode ser chamado uma vez por stream; pedir outro reader (ou cancelar e
 * tentar de novo) depois de já ter lido é erro ("stream is locked").
 */
export class SseReader {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private buffer = '';

  constructor(response: Response) {
    if (!response.body) throw new Error('resposta sem corpo de stream');
    this.reader = response.body.getReader();
  }

  async read(count: number, timeoutMs = 10_000): Promise<ParsedSseEvent[]> {
    const events: ParsedSseEvent[] = [];
    const deadline = Date.now() + timeoutMs;

    while (events.length < count) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;

      const result = await Promise.race([
        this.reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), remaining),
        ),
      ]);
      if (result.done) break;

      this.buffer += this.decoder.decode(result.value, { stream: true });
      let separatorIndex = this.buffer.indexOf('\n\n');
      while (separatorIndex !== -1) {
        const raw = this.buffer.slice(0, separatorIndex);
        this.buffer = this.buffer.slice(separatorIndex + 2);
        if (raw.trim().length > 0) events.push(parseBlock(raw));
        separatorIndex = this.buffer.indexOf('\n\n');
      }
    }

    return events;
  }

  async close(): Promise<void> {
    await this.reader.cancel().catch(() => undefined);
  }
}

/** Atalho pra quando só se precisa ler uma vez e descartar a conexão. */
export async function collectSseEvents(
  response: Response,
  count: number,
  timeoutMs = 10_000,
): Promise<ParsedSseEvent[]> {
  const reader = new SseReader(response);
  try {
    return await reader.read(count, timeoutMs);
  } finally {
    await reader.close();
  }
}
