export async function localCall<T>(op: string, args?: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/local", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, args: args ?? {} }),
  });
  const json = (await response.json()) as { data?: T; error?: { message?: string } };
  if (!response.ok) throw new Error(json.error?.message || "Request failed.");
  return json.data as T;
}
