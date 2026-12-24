# Сайт SkyNet

- `python site/build.py` збирає все в `site/dist` (не в git): сторінка + копія `desktop/ui/v2` як жива демоверсія (`app/demo.html`).
- `node site/shots.js [вкладка…]` перезнімає екрани в `img/`, коли змінився інтерфейс (спершу `python -m http.server 8099` з кореня).
- Усе на сторінці має справді працювати в додатку. Оплати ще немає.
- `main.js`: `PRICES` це три тарифи; `RELEASED = true`, коли в `oko794314-cmyk/skynet-releases` вийде перший випуск, тоді кнопки завантаження оживуть.
