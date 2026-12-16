export async function GET() {
  const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("id,total\n")); c.close(); } });
  return new Response(stream, { headers: { "content-type": "text/csv" } });
}
