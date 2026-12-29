// Boots the real app on a free port, with its own data file and no Gemini key.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const dir = mkdtempSync(join(tmpdir(), "shopfront test-")); // the space is deliberate
process.env.DATA_FILE = join(dir, "data.json");
process.env.VERCEL = "1"; // import the app without letting it listen on its own port
delete process.env.GEMINI_API_KEY;
delete process.env.PUBLIC_URL;

const SHOP = "sweet-crumb-bakery";
let server, base;

before(async () => {
  const { default: app } = await import("../server.js");
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); });

const get = (path) => fetch(base + path);
const post = (path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("the three pages are served", async () => {
  for (const page of ["/", "/dash.html", "/pay.html"]) assert.equal((await get(page)).status, 200, page);
});

test("names inherited from Object are not shops or carts", async () => {
  for (const name of ["constructor", "__proto__", "toString"]) {
    assert.equal((await get(`/api/shops/${name}`)).status, 404, `shop ${name}`);
    assert.equal((await get(`/api/carts/${name}`)).status, 404, `cart ${name}`);
  }
});

test("an agent can search and check out; the buyer's email never leaves the server", async () => {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${SHOP}`)));
  const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);

  const { products } = await call("search_products", { query: "gluten-free cupcakes" });
  assert.equal(products[0].id, "p1");
  const checkout = await call("create_checkout", { items: [{ id: "p1", qty: 1 }] });
  await client.close();
  const cartId = new URL(checkout.checkoutUrl).searchParams.get("cart");

  const paid = await post(`/api/carts/${cartId}/paid`, {
    id: "ORDER1", status: "COMPLETED",
    payer: { name: { given_name: "Ada" }, email_address: "ada@example.com" },
    purchase_units: [{ payments: { captures: [{ id: "CAP1", amount: { currency_code: "USD", value: String(checkout.total) } }] } }],
  });
  assert.equal(paid.status, 200);

  const activity = await (await get(`/api/shops/${SHOP}/activity`)).text();
  const cart = await (await get(`/api/carts/${cartId}`)).text();
  assert.match(activity, /ORDER1/);
  assert.doesNotMatch(activity + cart, /ada@example\.com/);
});

test("onboarding creates a shop and rejects products without prices", async () => {
  assert.equal((await post("/api/shops", { name: "Clay Corner", products: "no prices here" })).status, 400);
  const made = await post("/api/shops", { name: "Clay Corner", products: "Blue mug - $18 - 350ml" });
  assert.equal(made.status, 201);
  assert.equal((await made.json()).slug, "clay-corner");
});
