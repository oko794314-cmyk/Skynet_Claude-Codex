# 3D-маскот

Модель повністю процедурна: форма, тканина й обличчя рахуються в коді, файлів моделей немає.

- `src/parts.js` — форма частин, `src/sdf.js` — ліплення сітки
- `src/materials.js` — вовна, метал, обличчя (шейдер)
- `src/poses.js` — пози й анімації: `idle`, `walk`, `wave`, `think`, `celebrate`
- `src/mascot.js` — збірка, світло, пауза, коли маскота не видно

Зібрати: `npm install && npm run build` → `desktop/ui/mascot/mascot.js`.

У застосунку модель підвантажує `desktop/ui/skynet-mascot.js`:

```js
const m = await SkMascot.mount(img, "wave"); // замість картинки
m.play("think");
m.play("celebrate", { once: true });
```

Вимкнути й лишити картинку: `localStorage["skynet.mascot3d"] = "0"`.
