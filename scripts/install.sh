#!/bin/sh
# Installs or upgrades `sdd` into ~/.sdd/bin on macOS, Linux, or WSL (zero user-project code clutter).
#
# Quick Start (macOS / Linux / WSL):
#   curl -fsSL https://raw.githubusercontent.com/Mengqi7/aicoding-sdd-foundation/main/scripts/install.sh | sh
#
# Local Checkout Mode:
#   sh ./scripts/install.sh --from-local .

set -eu

fail() { echo "sdd install: $*" >&2; exit 1; }

main() {
  FROM_LOCAL=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --from-local) FROM_LOCAL="$2"; shift 2 ;;
      --git-url) SDD_GIT_URL="$2"; shift 2 ;;
      --branch) SDD_BRANCH="$2"; shift 2 ;;
      --home) SDD_HOME="$2"; shift 2 ;;
      --no-path) SDD_NO_PATH="1"; shift 1 ;;
      *) fail "unknown argument: $1" ;;
    esac
  done

  TARGET_HOME="${SDD_HOME:-$HOME/.sdd}"
  BIN_DIR="$TARGET_HOME/bin"
  RUNTIME_DIR="$TARGET_HOME/runtime"
  mkdir -p "$BIN_DIR"

  DEFAULT_GIT_URL="https://github.com/Mengqi7/aicoding-sdd-foundation.git"
  DEFAULT_RELEASES_URL="https://github.com/Mengqi7/aicoding-sdd-foundation/releases"

  if [ -z "$FROM_LOCAL" ] && [ -z "${SDD_GIT_URL:-}" ] && [ -z "${SDD_RELEASES_URL:-}" ] && [ -z "${SDD_DOWNLOAD_URL:-}" ]; then
    SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd || true)"
    if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/../package.json" ]; then
      FROM_LOCAL="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
    elif [ "${SDD_PREFER_BINARY:-0}" != "1" ] && command -v git >/dev/null 2>&1 && command -v node >/dev/null 2>&1; then
      SDD_GIT_URL="$DEFAULT_GIT_URL"
    else
      SDD_RELEASES_URL="$DEFAULT_RELEASES_URL"
    fi
  fi

  if [ -n "$FROM_LOCAL" ]; then
    command -v node >/dev/null 2>&1 || fail "Node.js >=18 is required for --from-local install."
    ABS_LOCAL="$(CDPATH= cd -- "$FROM_LOCAL" && pwd)"
    echo "[SDD Installer] Installing from local source: $ABS_LOCAL -> $TARGET_HOME ..."
    node "$ABS_LOCAL/scripts/build.mjs" >/dev/null
    node "$ABS_LOCAL/dist/cli/index.js" install --from "$ABS_LOCAL" --home "$TARGET_HOME" --no-path
  elif [ -n "${SDD_GIT_URL:-}" ]; then
    command -v git >/dev/null 2>&1 || fail "git is required when SDD_GIT_URL is set."
    command -v node >/dev/null 2>&1 || fail "Node.js >=18 is required when SDD_GIT_URL is set."
    echo "[SDD Installer] Installing from Git repository: $SDD_GIT_URL -> $RUNTIME_DIR ..."
    if [ ! -d "$RUNTIME_DIR/.git" ]; then
      rm -rf "$RUNTIME_DIR"
      if [ -n "${SDD_BRANCH:-}" ]; then
        git clone --depth 1 --branch "$SDD_BRANCH" "$SDD_GIT_URL" "$RUNTIME_DIR"
      else
        git clone --depth 1 "$SDD_GIT_URL" "$RUNTIME_DIR"
      fi
    else
      git -C "$RUNTIME_DIR" remote set-url origin "$SDD_GIT_URL"
      if [ -n "${SDD_BRANCH:-}" ]; then
        git -C "$RUNTIME_DIR" fetch --depth 1 origin "$SDD_BRANCH"
      else
        git -C "$RUNTIME_DIR" fetch --depth 1 origin
      fi
      git -C "$RUNTIME_DIR" reset --hard FETCH_HEAD
    fi

    node "$RUNTIME_DIR/scripts/build.mjs" >/dev/null
    SHIM="$BIN_DIR/sdd"
    cat > "$SHIM" << 'EOF'
#!/bin/sh
SDD_BIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec node "$SDD_BIN_DIR/../runtime/dist/cli/index.js" "$@"
EOF
    chmod +x "$SHIM"
    node "$RUNTIME_DIR/dist/cli/index.js" install --from "$RUNTIME_DIR" --home "$TARGET_HOME" --no-path >/dev/null
    # Preserve original SDD_GIT_URL in install-manifest.json so `sdd upgrade` pulls from remote!
    SDD_GIT_URL_ENV="$SDD_GIT_URL" SDD_BRANCH_ENV="${SDD_BRANCH:-}" SDD_MANIFEST_FILE="$TARGET_HOME/install-manifest.json" node -e '
      const fs = require("fs");
      const p = process.env.SDD_MANIFEST_FILE;
      const m = JSON.parse(fs.readFileSync(p, "utf8"));
      m.mode = "git";
      m.source = process.env.SDD_GIT_URL_ENV;
      if (process.env.SDD_BRANCH_ENV) m.branch = process.env.SDD_BRANCH_ENV;
      fs.writeFileSync(p, JSON.stringify(m, null, 2) + "\n");
    '
    echo "[SDD Installer] Installed $($SHIM --version) -> $SHIM"
  else
    OS="$(uname -s)"
    ARCH="$(uname -m)"
    case "$OS" in
      Darwin) PLATFORM="darwin" ;;
      Linux)  PLATFORM="linux" ;;
      *) fail "unsupported OS: $OS" ;;
    esac
    case "$ARCH" in
      x86_64|amd64) CPU="x64" ;;
      arm64|aarch64) CPU="arm64" ;;
      *) fail "unsupported CPU: $ARCH" ;;
    esac
    ASSET="sdd-${PLATFORM}-${CPU}"
    VER="${SDD_VERSION:-latest}"
    if [ -n "${SDD_DOWNLOAD_URL:-}" ]; then
      BASE="${SDD_DOWNLOAD_URL%/}"
    elif [ -n "${SDD_RELEASES_URL:-}" ]; then
      REL="${SDD_RELEASES_URL%/}"
      if [ "$VER" = "latest" ]; then BASE="$REL/latest/download"; else BASE="$REL/download/$VER"; fi
    else
      fail "specify SDD_GIT_URL, SDD_RELEASES_URL, SDD_DOWNLOAD_URL, or --from-local <dir>."
    fi

    TMP_DIR="$(mktemp -d)"
    trap 'rm -rf "$TMP_DIR"' EXIT
    curl -fsSL "$BASE/SHA256SUMS" -o "$TMP_DIR/SHA256SUMS"
    EXPECTED="$(awk -v a="$ASSET" '$2 == a { print $1; exit }' "$TMP_DIR/SHA256SUMS")"
    [ -n "$EXPECTED" ] || fail "$ASSET not found in SHA256SUMS"
    curl -fsSL "$BASE/$ASSET" -o "$TMP_DIR/$ASSET"

    if command -v sha256sum >/dev/null 2>&1; then
      ACTUAL="$(sha256sum "$TMP_DIR/$ASSET" | awk '{print $1}')"
    else
      ACTUAL="$(shasum -a 256 "$TMP_DIR/$ASSET" | awk '{print $1}')"
    fi
    [ "$ACTUAL" = "$EXPECTED" ] || fail "SHA256 mismatch for $ASSET"

    chmod +x "$TMP_DIR/$ASSET"
    "$TMP_DIR/$ASSET" --version >/dev/null
    mv "$TMP_DIR/$ASSET" "$BIN_DIR/sdd"
    echo "[SDD Installer] Installed $("$BIN_DIR/sdd" --version) -> $BIN_DIR/sdd"
  fi

  case ":${PATH:-}:" in
    *":$BIN_DIR:"*) ;;
    *)
      echo ""
      echo "Add $BIN_DIR to your PATH if not already configured:"
      echo "  export PATH=\"$BIN_DIR:\$PATH\""
      ;;
  esac
}

main "$@"
