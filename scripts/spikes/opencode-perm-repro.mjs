// Spike: reproduce the "click Allow -> session dies" flow.
// Creates a fresh session, asks for a file write (permission fires in ask
// mode), answers the permission exactly like src/server.ts does
// (POST /session/{sid}/permission/{pid} body {response:"once"}), and prints
// every event that follows. Run with the opencode server on :4096 up.
const OP = process.env.OP_URL ?? "http://127.0.0.1:4096";
const DIR = process.env.PROBE_DIR ?? "D:\\Proyects\\gitbot\\.smoke-workspace\\smoke";
const MODEL = { providerID: "magpie", modelID: "auto/deepseek-v4.1-flash-1017" };

const events = [];
const sub = fetch(`${OP}/event`).then(async (r) => {
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value);
    let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.startsWith("data: ")) continue;
      try {
        const e = JSON.parse(line.slice(6));
        if (e.properties?.sessionID === SID) {
          events.push(e);
          const brief =
            e.type === "permission.asked" || e.type === "permission.response"
              ? JSON.stringify({ id: e.properties.id, type: e.properties.type ?? e.properties.permission, patterns: e.properties.patterns })
              : "";
          console.log(new Date().toISOString().slice(11, 19), e.type, brief);
        }
      } catch {}
    }
  }
});

// 1. New session
const created = await fetch(`${OP}/session`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ directory: DIR }),
});
const createdBody = await created.json().catch(() => ({}));
const SID = createdBody.data?.id ?? createdBody.id;
if (!SID) {
  console.error("could not create session:", created.status, JSON.stringify(createdBody).slice(0, 200));
  process.exit(1);
}
console.log("session:", SID, "( http://127.0.0.1:4096 )");
globalThis.SID = SID;

// 2. Prompt that will want to write a file
const prompt = await fetch(`${OP}/session/${SID}/message`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    parts: [{ type: "text", text: "Create a file named perm-probe.txt with the content: hola. Then say done." }],
    model: MODEL,
  }),
});
console.log("prompt status:", prompt.status);

// 3. Wait for the permission request, then answer it like GitBot does.
let answered = false;
const deadline = Date.now() + 120_000;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 500));
  const req = events.find(
    (e) => e.type === "permission.asked" && e.properties?.id,
  );
  if (req && !answered) {
    answered = true;
    const pid = req.properties.id;
    const respond = await fetch(`${OP}/session/${SID}/permission/${pid}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response: "once" }),
    });
    const body = await respond.text().catch(() => "");
    console.log(
      `>>> answered permission ${pid.slice(0, 12)}… status=${respond.status} body=${body.slice(0, 200)}`,
    );
  }
  const terminal = events.some((e) => e.type === "session.idle" || e.type === "session.error");
  if (answered && terminal) break;
}

const types = events.map((e) => e.type);
console.log("\nfinal events:", JSON.stringify([...new Set(types)]));
console.log("idle?", types.includes("session.idle"), "| error?", types.includes("session.error"));
console.log("permission answered:", answered);
process.exit(0);
