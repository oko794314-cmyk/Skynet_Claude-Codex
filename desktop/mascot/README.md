# 3D-маскот

Модель повністю процедурна: форма, тканина й обличчя рахуються в коді, файлів моделей немає.

- `src/parts.js` — форма частин, `src/sdf.js` — ліплення сітки
- `src/materials.js` — вовна з ворсом, метал, обличчя (шейдер)
- `src/poses.js` — пози (`idle`, `walk`, `run`, `sit`, `sleep`, `work`, `dance`, `wave`, `think`, `celebrate`, `held`, `fall`…) і 14 емоцій `EMOTIONS`, що лягають поверх будь-якої пози
- `src/mascot.js` — збірка, світло, пауза, коли маскота не видно

Зібрати: `npm install && npm run build` → `desktop/ui/mascot/mascot.js`.

У застосунку модель підвантажує `desktop/ui/skynet-mascot.js`:

```js
const m = await SkMascot.mount(img, "wave"); // замість картинки
m.play("think");
m.emote("love", 3);          // емоція на 3 секунди
await m.portalIn(1);         // зайти в портал праворуч (-1 — ліворуч)
await m.portalOut(-1);       // вийти з порталу
```

Вимкнути й лишити картинку: `localStorage["skynet.mascot3d"] = "0"`.

## Маскот на робочому столі

- `desktop/ui/skynet-pet-brain.js` — характер: куди йти, на яке вікно сісти, як реагувати. Не знає про Windows.
- `desktop/ui/pet.html` — прозоре вікно «pet»: миша, меню, події агента.
- `desktop/src-tauri/src/pet.rs` — рух вікна, прив'язка до чужих вікон, рамки видимих вікон (без назв і вмісту).
- `desktop/ui/skynet-pet.js` — вмикання. Налаштування → Острівець → Маскот, або правий клік по маскоту → «Сховати».

Нова поведінка в `pet.rs` діє лише після перезбирання застосунку (`build-app.bat`).
