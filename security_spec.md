# Security Specification — Multi-Tenant SaaS Firestore Rules

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every business record (`config`, `compras`, `ventas`, `mermas`, `inventario`) lives exclusively under `/usuarios/{uid}/...` and carries `ownerId == uid == request.auth.uid`.
2. **Lifetime License Gate**: Reading or writing any business subcollection under `/usuarios/{uid}/...` strictly requires `usuarios/{uid}.isProInventory == true` and `request.auth.token.email_verified == true`.
3. **Anti-Self-Promotion**: A user can never directly set or flip `isProInventory` to `true` on `/usuarios/{uid}` unless an authentic document exists at `/licencias_pendientes/{email}` matching their verified email AND that pending document is atomically deleted in the same batch (`!existsAfter(...)`).
4. **PII Isolation**: Neither `/usuarios` nor `/licencias_pendientes` allows collection-level `list` queries by regular users; single-document `get` is restricted strictly to the verified owner.
5. **Strict Schema & Bounds**: Every string has explicit `.size()` limits, arrays (`categorias`) are capped (`<= 40`), IDs match `^[a-zA-Z0-9_\-]+$`, shadow fields are blocked via `hasOnly()`, and timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Grant Pro on Create**: `POST /usuarios/attackerUid` with `{ uid: "attackerUid", email: "a@b.com", displayName: "A", isProInventory: true, ... }` when no `licencias_pendientes/a@b.com` exists.
2. **Self-Grant Pro on Update**: `PATCH /usuarios/attackerUid` flipping `isProInventory: false -> true` without deleting a valid pending license.
3. **Non-Atomic License Claim (Double-Claim Replay)**: Setting `usuarios/{uid}.isProInventory = true` while leaving `licencias_pendientes/{email}` undeleted.
4. **Cross-Tenant Read**: User B (`uidB`, `isProInventory: true`) attempts `GET /usuarios/uidA/ventas/v1`.
5. **Cross-Tenant List**: User B attempts `LIST /usuarios/uidA/compras`.
6. **Unlicensed Subcollection Write**: Authenticated User A (`isProInventory: false`) attempts `CREATE /usuarios/uidA/ventas/v1`.
7. **Unverified Email Access**: User with `email_verified: false` attempts to read `licencias_pendientes/{email}` or write to `usuarios/{uid}/config/general`.
8. **Shadow Field Injection**: Pro user creates `/usuarios/uidA/ventas/v1` with an extra ghost key `{ isAdmin: true }`.
9. **Identity Spoofing in Subcollection**: Pro user creates `/usuarios/uidA/compras/c1` with `ownerId: "victimUid"`.
10. **ID Poisoning**: Pro user writes `/usuarios/uidA/mermas/` with a 500-character document ID containing special characters.
11. **Timestamp Forgery**: Pro user creates `/usuarios/uidA/inventario/i1` with a backdated client timestamp instead of `request.time`.
12. **Array / Payload Exhaustion**: Pro user updates `/usuarios/uidA/config/general` with 100 categories (> 40 max) or a 10KB `nombreNegocio`.
