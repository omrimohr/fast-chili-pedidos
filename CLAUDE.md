# Fast Chili · Pedidos — how this repo works

Owner: Omri. Fast Chili is a fruit, vegetable and abarrotes distributor in Bacalar (owner Emiliano, "Pumi"). Clients (restaurants, hotels) order the night before; Emiliano packs and buys; the driver delivers. Spanish UI, phone-first. Answer Omri in English, short.

## DEPLOY RULE (Omri) — read first
- **Nothing goes live until Omri writes "deploy".** `main` is live (GitHub Pages + the Apps Script Action on `apps-script/**`). Work on `dev`, run the tests, show him screenshots, and push `dev` → `main` ONLY after he writes "deploy".
- New features: show a mock-up first, then build on `dev`.
- Changes apply going forward; anything that rewrites past orders or Sheet data needs his OK first.

## UI RULES (from his corrections)
- **Never change parts he already approved** when adding a feature. Keep the design consistent.
- **Test at 320–360 px width before showing him**, in a real phone-size browser. Every row stays on one line.
- His phone's default button styles override weak CSS: force the app's own button styles and test against hostile defaults.
- Units and buttons must look clearly different from plain text.
- Every mock-up image gets a visible title saying what it shows; explain how options differ.
- Plain rows, few pills/chips.
- His Google apps are in English: give Sheet instructions with English menu names.

## Pieces
| Piece | Where |
|---|---|
| Client app | `pedido.html?c=TOKEN` (token per client in tab Clientes) |
| Staff app | `equipo.html?k=STAFF_KEY` (Emiliano: Pedidos, Compras, Clientes) or `?k=DRIVER_KEY` (driver: deliveries) |
| Backend | `apps-script/Code.gs` → Apps Script web app bound to the Sheet "Fast Chili · Pedidos (base de datos)", account ceo.gmiexperience@gmail.com. Contract: `API.md` (keep it in step with the code) |
| Deploy | push to `main` touching `apps-script/**` → `.github/workflows/deploy-apps-script.yml` (clasp push + deploy, same URL; secret `CLASPRC_JSON`). Never break `doPost`. Check the Action run after every deploy. |
| Keep-warm | `.github/workflows/keep-warm.yml` pings the exec URL every 5 min (runs from `main`) |

## Tests
- `node backend/test_mock.js`; local run: `node backend/mock_server.js`, then `http://localhost:8787/pedido.html?c=demo-aminah&api=local`.
- Mock-ups and screenshots use the mock server's demo data, never invented client names or order numbers presented as real.

## Data rules
- "ENTREGADO" shows only when the driver marks an order delivered (never "recibido"). Orders can be edited until delivered.
- eleventa (Windows, scale) stays for invoices and notas; this app does not replace it.
