# Fast Chili Pedidos — API contract

Backend: Google Apps Script web app bound to a Google Sheet. Deployed as "Execute as: me, Who has access: Anyone".
Frontend calls `fetch(API_URL, {method:'POST', body: JSON.stringify(req)})` with NO custom headers (text/plain, avoids CORS preflight). Apps Script follows redirect; response is JSON `{ok:true, ...}` or `{ok:false, error:"mensaje en español"}`.

Dates: `YYYY-MM-DD`. Timestamps: `YYYY-MM-DD HH:mm` in America/Cancun.

## Sheet tabs (row 1 = headers, exact names)

- **Productos**: id, nombre, categoria, unidades (comma list, first = default, e.g. `kg,pza`), marca, presentacion, visible (SI/NO), precio_lista, revisar, unidades_chicas (added automatically to the header row by `client.init`/`staff.day` if missing, no need to run setup; blank/SI = also offer `g` for kg and `ml` for lt/l; NO = don't)
- **Clientes**: id, nombre, token, secciones (comma list), whatsapp, factura (SI/NO), ubicacion (maps link), activo (SI/NO)
- **Pedidos**: numero, cliente_id, cliente, seccion, creado, editado, entrega, estado (nuevo|preparado|entregado), nota, entregado_en
- **Lineas**: numero, idx, producto_id (blank if new), nombre, unidad, cantidad, nuevo (SI/NO), empacado (SI/NO)
- **Compras**: entrega, clave (`nombre|unidad`), comprado (SI/NO)
- **Config**: clave, valor — rows: STAFF_KEY, DRIVER_KEY, NEXT_NUM (int), PREFIJO (`FC-`)

## Order object
```
{numero:"FC-0143", cliente_id, cliente, seccion:"Bar"|"", creado, editado:""|ts, entrega:"2026-12-14",
 estado:"nuevo", nota:"", entregado_en:"",
 items:[{producto_id:"P001"|"", nombre:"Jitomate", unidad:"kg", cantidad:2.5, nuevo:false, empacado:false}]}
```

## Client actions (auth: `token` = Clientes.token, activo=SI)
- `{action:"client.init", token}` → `{client:{id,nombre,secciones:[]}, products:[{id,nombre,categoria,unidades:[],marca,presentacion}] (visible=SI only), top:[product ids, max 5, most frequent in this client's past lines; empty if none], orders:[last 30 orders of client, newest first]}`
- `{action:"client.submit", token, order:{numero?, seccion, entrega, nota, items:[{producto_id, nombre, unidad, cantidad, nuevo}]}}` → `{order}`
  - no numero → new number (PREFIJO + NEXT_NUM zero-padded to 4; increment under LockService)
  - with numero → must belong to client and estado != entregado; replaces lines, sets editado; resets empacado.
  - validates: ≥1 item or nota; cantidad > 0.
- Notes: `client.init` products have `g`/`ml` appended server-side (unless unidades_chicas=NO). The visible-products list is cached 10 min in CacheService; add a product row or change Config `CATALOG_VER` to refresh at once. `client.submit` accepts a `seccion` not yet in the client's list and adds it (response also has `secciones`).
- `{action:"client.addSection", token, seccion}` → `{secciones:[]}`

## Staff actions (auth: `key` = STAFF_KEY (role emiliano) or DRIVER_KEY (role reparto))
- `{action:"staff.day", key, entrega}` → `{role, orders:[all orders with that entrega, with items], bought:{clave:true}, clients:{id:{whatsapp,ubicacion}}, categories:{producto_id:categoria}, counts:{'YYYY-MM-DD':n}}` (categories covers every producto_id referenced in that day's lines; new/custom items have no id, so the frontend groups them under "Productos nuevos") `counts` = number of orders per entrega date for today..today+7 (America/Cancun), used by the staff day row.
- `{action:"staff.pack", key(STAFF), numero, idx, empacado:bool}` → `{order}`
- `{action:"staff.status", key, numero, estado}` → `{order}` (DRIVER may only set entregado / back to preparado; sets entregado_en)
- `{action:"staff.bought", key(STAFF), entrega, clave, comprado:bool}` → `{}`
