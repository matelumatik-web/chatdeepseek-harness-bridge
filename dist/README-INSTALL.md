# Установка ChatDeepSeek → DeepSeek Harness (macOS)

В архиве — DSH-плагин `@local/dsh-chatdeepseek-bridge` 1.5.0 и Chrome-расширение
«ChatDeepSeek → DeepSeek Harness» 1.9.2. Плагин поднимает loopback-HTTP endpoint
`127.0.0.1:52723`, расширение передаёт через него текст в текущую открытую
сессию DSH. Переключение сессии в основном окне Harness меняет адресата
следующей передачи; новая сессия не создаётся.

> **Не получается установить вручную?** Попросите агента с доступом к терминалу и
> Chrome: «Установи и настрой ChatDeepSeek → DeepSeek Harness по README из
> https://github.com/matelumatik-web/chatdeepseek-harness-bridge и проверь связь».
> Он сам установит плагин, загрузит расширение, сгенерирует токен и заполнит
> локальную конфигурацию.

**В архиве нет `token` и `allowedOrigins`.** В
`dsh-chatdeepseek-bridge/cordis.patch.example.yml` только плейсхолдеры. Заполните их
локально после распаковки; заполненный `cordis.patch.yml` не публикуйте и не
передавайте.

## Состав

- `install.sh` — preflight, staging и регистрация плагина, открытие Chrome.
- `uninstall.sh` — снятие плагина, symlink и staging-каталога.
- `dsh-chatdeepseek-bridge/` — исходники и ресурсы host-плагина.
- `chrome-extension/` — unpacked Manifest V3 расширение.

## Требования

- macOS и Google Chrome;
- Node.js `^22.19.0` или `>=24`;
- DeepSeek Harness `>=0.3.0-rc.1` и команда `dsh` в `PATH` — `install.sh`
  проверяет `node` и `dsh` до любых изменений;
- инициализированный профиль DSH (обычно `desktop`); для штатного
  `dsh plugin add` также нужен `pnpm` в `PATH`, поскольку CLI передаёт команду ему;
- открытая неархивная сессия DSH в основном окне Harness.

Перед установкой или удалением лучше закрыть DSH: CLI меняет файлы его профиля.

## Установка

1. Распакуйте ZIP целиком в отдельный каталог и перейдите в него:

   ```sh
   mkdir -p ChatDeepSeek-Harness-bridge-v1.5.0
   unzip ChatDeepSeek-Harness-bridge-v1.5.0.zip -d ChatDeepSeek-Harness-bridge-v1.5.0
   cd ChatDeepSeek-Harness-bridge-v1.5.0
   ```

   При необходимости восстановите права: `chmod +x install.sh uninstall.sh`.
2. Запустите `./install.sh`. Скрипт проверит `node` и `dsh`, скопирует плагин в
   `~/dsh-chatdeepseek-bridge`. При первом запуске он создаст там
   `cordis.patch.yml` из безопасного шаблона и остановится с кодом 2 — это
   ожидаемый шаг перед настройкой, а не завершённая установка. Плагин в DSH на
   этом шаге ещё не регистрируется.
3. Загрузите расширение: откройте `chrome://extensions`, включите «Режим
   разработчика», нажмите «Загрузить распакованное расширение» и выберите
   `chrome-extension/` из распакованного архива. Запомните показанный ID. Он
   стабилен, потому что закреплён полем `manifest.key`.
4. Заполните `~/dsh-chatdeepseek-bridge/cordis.patch.yml` (права `0600`):
   - `token` — случайные 64+ hex-символа (минимум 32 байта и 10 разных hex-цифр).
     Сгенерировать: `openssl rand -hex 32`;
   - `allowedOrigins` — точный origin вашего загруженного расширения вида
     `chrome-extension://<ID из chrome://extensions>` (32 строчные латинские буквы
     `a`–`p`). Это единственный разрешённый Origin, не используйте `*`.

   Сессия в конфигурации не задаётся: плагин берёт её из основного окна Harness.
   Если в старой конфигурации остался `sessionId`, его можно удалить — он
   игнорируется.
5. Снова запустите `./install.sh`. Теперь он ставит плагин штатно:
   `dsh plugin --profile <профиль> add ~/dsh-chatdeepseek-bridge` (профиль по
   умолчанию `desktop`, переопределяется `DSH_PROFILE`). После этого откроется
   `chrome://extensions`.
6. Откройте настройки расширения (кнопка действия расширения или «Сведения» →
   «Параметры расширения») и сохраните тот же `token` и endpoint
   `http://127.0.0.1:52723`. После сохранения перезагрузите
   `https://chat.deepseek.com`.
7. Убедитесь, что плагин виден в **Plugins** под именем «Мост ChatDeepSeek», а
   панель на chat.deepseek.com показывает «✓ Связь с Harness есть». Если DSH был
   открыт, перезапустите его перед проверкой.

### Если `dsh plugin add` не сработал

Скрипт выведет ошибку CLI и создаст symlink fallback:

```text
~/.dsh/profiles/<профиль>/node_modules/@local/dsh-chatdeepseek-bridge
  -> ~/dsh-chatdeepseek-bridge
```

Это только аварийная ссылка: она не заменяет регистрацию пакета в профиле DSH.
Разберите ошибку `dsh plugin add` (например, отсутствует `pnpm` или профиль не
инициализирован), затем повторите `./install.sh`. Если плагин установился, но не
виден, проверьте **Plugins** и перезапустите DSH.

## Удаление

Запустите `./uninstall.sh`. Он попытается выполнить
`dsh plugin --profile <профиль> remove @local/dsh-chatdeepseek-bridge`, затем снимет
symlink, указывающий на `~/dsh-chatdeepseek-bridge`, и удалит этот staging-каталог
(вместе с локальным `cordis.patch.yml`). Если `dsh` недоступен, скрипт всё равно
снимет symlink и staging, но предупредит, что запись в профиле могла остаться.
После этого вручную удалите расширение на `chrome://extensions`. Если оно
загружено из временно распакованного каталога, расширение перестанет работать
при удалении этого каталога.

## Проверка целостности

Рядом с ZIP лежит `ChatDeepSeek-Harness-bridge-v1.5.0.zip.sha256`. В каталоге с
ними:

```sh
shasum -a 256 -c ChatDeepSeek-Harness-bridge-v1.5.0.zip.sha256
```

ZIP распаковывается в текущий каталог и содержит на верхнем уровне `install.sh`,
`uninstall.sh`, `README-INSTALL.md`, `dsh-chatdeepseek-bridge/` и
`chrome-extension/`.
