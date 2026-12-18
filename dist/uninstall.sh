#!/usr/bin/env bash
# Удаляет staged-плагин ChatDeepSeek -> DSH bridge и symlink fallback (macOS).
set -euo pipefail

STAGE="$HOME/dsh-chatdeepseek-bridge"
PROFILE_NAME="${DSH_PROFILE:-desktop}"
PROFILE_DIR="$HOME/.dsh/profiles/$PROFILE_NAME"
LINK="$PROFILE_DIR/node_modules/@local/dsh-chatdeepseek-bridge"
PLUGIN_NAME='@local/dsh-chatdeepseek-bridge'
PLUGIN_DESCRIPTION='"name"[[:space:]]*:[[:space:]]*"@local/dsh-chatdeepseek-bridge"'

say() { printf '%s\n' "$*"; }
warn() { printf 'Внимание: %s\n' "$*" >&2; }

# Снимаем штатную регистрацию, если CLI доступен. Даже при её ошибке
# локальный staging и symlink всё равно очищаем.
if command -v dsh >/dev/null 2>&1; then
  remove_status=0
  dsh plugin --profile "$PROFILE_NAME" remove "$PLUGIN_NAME" || remove_status=$?
  if [ "$remove_status" -eq 0 ]; then
    say "dsh plugin remove: $PLUGIN_NAME удалён из профиля $PROFILE_NAME."
  else
    warn "dsh plugin remove завершился с кодом $remove_status; продолжаю локальную очистку."
  fi
else
  warn "dsh не найден в PATH: запись о плагине в профиле $PROFILE_NAME не удалялась."
fi

if [ -L "$LINK" ]; then
  target="$(readlink "$LINK" || true)"
  link_real="$(cd -P "$LINK" 2>/dev/null && pwd -P || true)"
  stage_real="$(cd -P "$STAGE" 2>/dev/null && pwd -P || true)"
  if [ "$target" = "$STAGE" ] || [ "$target" = "$STAGE/" ] || { [ -n "$link_real" ] && [ "$link_real" = "$stage_real" ]; }; then
    rm -f "$LINK"
    say "Symlink удалён: $LINK"
  else
    warn "symlink $LINK указывает не на $STAGE; оставляю его без изменений."
  fi
fi

if [ -d "$STAGE" ] && [ ! -L "$STAGE" ]; then
  if [ -f "$STAGE/package.json" ] && grep -q "$PLUGIN_DESCRIPTION" "$STAGE/package.json"; then
    rm -rf "$STAGE"
    say "Staged-каталог удалён: $STAGE"
  else
    warn "не удаляю $STAGE: нет подтверждения, что это staging-каталог моста."
  fi
elif [ -e "$STAGE" ]; then
  warn "$STAGE не является обычным каталогом; оставляю без изменений."
fi

say "Локальная очистка завершена."
say "Расширение Chrome удалите вручную на chrome://extensions (кнопка «Удалить»)."
