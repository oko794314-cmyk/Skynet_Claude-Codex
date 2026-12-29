# Сайт SkyNet

- `python site/build.py` збирає все в `site/dist` (не в git): сторінка + копія `desktop/ui/v2` як жива демоверсія (`app/demo.html`).
- `node site/shots.js [вкладка…]` перезнімає екрани в `img/`, коли змінився інтерфейс (спершу `python -m http.server 8099` з кореня).
- Усе на сторінці має справді працювати в додатку. Зараз вільний доступ, цін на сайті немає; картки тарифів лишилися в додатку й чекають каси (`deploy/pay`).
- `img/phone-*.webp` це знімки з `node mobile/check/run.js <тека>` (`7-home`, `4-defense-request`), ширина 720.
- `main.js`: `RELEASED = true`, коли в `oko794314-cmyk/skynet-releases` вийде перший випуск із `Skynet-Setup.exe` і `Skynet.apk`. Тоді кнопки ведуть на останній випуск, а версія й розмір беруться з GitHub.
- Викласти: вміст `site/dist` у будь-який статичний хостинг, наприклад GitHub Pages того ж публічного репозиторію.
