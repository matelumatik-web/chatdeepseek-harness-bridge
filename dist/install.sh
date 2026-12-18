#!/usr/bin/env bash
# Установщик ChatDeepSeek -> DSH bridge из распакованного dist/ (macOS).
set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)"
PLUGIN_SRC="$SCRIPT_DIR/dsh-chatdeepseek-bridge"
EXT_SRC="$SCRIPT_DIR/chrome-extension"
STAGE="$HOME/dsh-chatdeepseek-bridge"
PROFILE_NAME="${DSH_PROFILE:-desktop}"
PROFILE_DIR="$HOME/.dsh/profiles/$PROFILE_NAME"
LINK_DIR="$PROFILE_DIR/node_modules/@local"
LINK="$LINK_DIR/dsh-chatdeepseek-bridge"
PLUGIN_NAME='@local/dsh-chatdeepseek-bridge'
PLUGIN_DESCRIPTION='"name"[[:space:]]*:[[:space:]]*"@local/dsh-chatdeepseek-bridge"'

say() { printf '%s\n' "$*"; }
warn() { printf 'Внимание: %s\n' "$*" >&2; }
fail() { printf 'Ошибка: %s\n' "$*" >&2; exit 1; }

# Preflight: нужны node и dsh в PATH.
command -v node >/dev/null 2>&1 || fail "node не найден в PATH. Установите Node.js и повторите."
command -v dsh >/dev/null 2>&1 || fail "dsh не найден в PATH. Установите DSH CLI и повторите."
[ -d "$PLUGIN_SRC" ] || fail "не найден каталог $PLUGIN_SRC; запускайте install.sh из распакованного архива."
[ -f "$PLUGIN_SRC/package.json" ] || fail "в $PLUGIN_SRC нет package.json."
[ -d "$EXT_SRC" ] || fail "не найден каталог $EXT_SRC; распакуйте архив целиком."

# Staging в ~/dsh-chatdeepseek-bridge. Чужой непустой каталог не перезаписываем.
if [ -e "$STAGE" ] && [ ! -d "$STAGE" ]; then
  fail "$STAGE существует, но это не каталог; ничего не заменяю."
fi
if [ -d "$STAGE" ] && [ -n "$(ls -A "$STAGE" 2>/dev/null || true)" ]; then
  if [ ! -f "$STAGE/package.json" ] || ! grep -q "$PLUGIN_DESCRIPTION" "$STAGE/package.json"; then
    fail "$STAGE уже существует и не похож на staging-каталог моста; ничего не удаляю."
  fi
fi

TMP_CONFIG=""
cleanup() {
  if [ -n "$TMP_CONFIG" ]; then rm -f -- "$TMP_CONFIG"; fi
}
trap cleanup EXIT

mkdir -p "$STAGE"
if [ -f "$STAGE/cordis.patch.yml" ]; then
  TMP_CONFIG="$(mktemp "${TMPDIR:-/tmp}/dsh-bridge-config.XXXXXX")"
  cp "$STAGE/cordis.patch.yml" "$TMP_CONFIG"
fi
cp -R "$PLUGIN_SRC/." "$STAGE/"
if [ -n "$TMP_CONFIG" ]; then
  cp "$TMP_CONFIG" "$STAGE/cordis.patch.yml"
fi
say "Staging обновлён: $STAGE"

CONFIG="$STAGE/cordis.patch.yml"
if [ ! -f "$CONFIG" ]; then
  cp "$STAGE/cordis.patch.example.yml" "$CONFIG"
  chmod 600 "$CONFIG"
  say "Создан шаблон конфигурации: $CONFIG"
  say "Заполните token, sessionId и allowedOrigins и запустите install.sh снова."
  say "ID расширения виден на chrome://extensions после загрузки распакованного $EXT_SRC."
  exit 2
fi
chmod 600 "$CONFIG" 2>/dev/null || true
if grep -q 'REPLACE_WITH_' "$CONFIG"; then
  say "Конфигурация ещё содержит плейсхолдеры: $CONFIG"
  say "Заполните token, sessionId и allowedOrigins и запустите install.sh снова."
  say "ID расширения виден на chrome://extensions после загрузки распакованного $EXT_SRC."
  exit 2
fi
say "Конфигурация найдена: $CONFIG"

# Основной путь: dsh plugin add. fallback: symlink в node_modules профиля.
add_status=0
dsh plugin --profile "$PROFILE_NAME" add "$STAGE" || add_status=$?
if [ "$add_status" -eq 0 ]; then
  say "Плагин установлен через dsh plugin add (профиль $PROFILE_NAME)."
else
  warn "dsh plugin add завершился с кодом $add_status; включаю fallback на symlink."
  [ -d "$PROFILE_DIR" ] || fail "профиль DSH не найден: $PROFILE_DIR. Запустите DSH Desktop один раз и повторите."
  if [ -e "$LINK" ] && [ ! -L "$LINK" ]; then
    fail "$LINK уже существует и не является symlink; ничего не заменяю."
  fi
  mkdir -p "$LINK_DIR"
  ln -sfn "$STAGE" "$LINK"
  say "Создан symlink: $LINK -> $STAGE"
  warn "Это аварийный путь: он создаёт ссылку, но не регистрирует пакет в профиле. Устраните ошибку dsh plugin add и повторите установку."
fi

CHROME_URL='chrome://extensions/'
if [ "${DSH_BRIDGE_NO_OPEN:-0}" != "1" ]; then
  if command -v open >/dev/null 2>&1; then
    open "$CHROME_URL" >/dev/null 2>&1 || say "Откройте вручную: $CHROME_URL"
  else
    say "Откройте вручную: $CHROME_URL"
  fi
fi

say ""
say "Дальше:"
say "1. В Chrome на $CHROME_URL включите «Режим разработчика»."
say "2. «Загрузить распакованное расширение» -> $EXT_SRC"
say "3. В настройках расширения укажите тот же token и endpoint http://127.0.0.1:52723."
say "4. Запустите/перезапустите DeepSeek Harness и обновите https://chat.deepseek.com."
