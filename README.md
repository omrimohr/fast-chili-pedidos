# Fast Chili · Pedidos

- `pedido.html?c=TOKEN` — app del cliente (cada cliente tiene su token en la hoja Clientes)
- `equipo.html?k=STAFF_KEY` — Emiliano (pedidos y compras)
- `equipo.html?k=DRIVER_KEY` — repartidor
- `backend/Code.gs` — Apps Script ligado a la hoja "Fast Chili · Pedidos (base de datos)"
- Prueba local: `node backend/mock_server.js` y abrir `http://localhost:8787/pedido.html?c=demo-aminah&api=local`
