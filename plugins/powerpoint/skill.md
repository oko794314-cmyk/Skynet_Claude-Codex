# PowerPoint
- Відкрити програму: open_app("PowerPoint"). Відкрити файл: find_files → open_file (.pptx).
- Слайдшоу: F5 з початку, Shift+F5 з поточного слайда, Esc завершити. Далі: Right/PageDown, назад: Left/PageUp, B — чорний екран.
- Новий слайд: Ctrl+M. Зберегти: Ctrl+S. Зберегти як (у т.ч. PDF): F12 і в «Тип файлу» обрати PDF.
- Перед натисканням клавіш: focus_window на вікно PowerPoint (у назві є «PowerPoint»).
- Перевір результат: ui_elements або look_at_screen (видно номер слайда чи режим показу).
- Не видаляй слайди й не перезаписуй файли без прохання.
- Без відкриття PowerPoint: прочитати слайди — office_read; нова презентація — powerpoint_create (title + slides [{title, bullets}]). Потім open_file і F5 для показу.
