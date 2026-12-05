export type ShortcutActionId =
  | 'selectPen'
  | 'selectWatercolor'
  | 'selectOil'
  | 'selectEraser'
  | 'selectEyedropper'
  | 'brushSizeDown'
  | 'brushSizeUp'
  | 'togglePressure'
  | 'holdStraightLine'
  | 'toggleGrid'
  | 'toggleFlipH'
  | 'toggleDrawingFlipH'
  | 'rotateDrawingLeft'
  | 'rotateDrawingRight'
  | 'resetDrawingRotation'
  | 'toggleGrayscale'
  | 'toggleLayout'
  | 'toggleReferencePane'
  | 'zoomOut'
  | 'zoomIn'
  | 'zoomReset'
  | 'undo'
  | 'redo'
  | 'toggleFocusMode'
  | 'toggleLayerPanel'
  | 'toggleTimer';

export type ShortcutCategory = 'tools' | 'brush' | 'view' | 'workspace';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  category: ShortcutCategory;
  defaultBinding: string | null;
}

export type ShortcutMap = Record<ShortcutActionId, string | null>;

export const SHORTCUT_CATEGORIES: { id: ShortcutCategory; label: string }[] = [
  { id: 'tools', label: '描画ツール' },
  { id: 'brush', label: 'ブラシ調整' },
  { id: 'view', label: '観察・表示' },
  { id: 'workspace', label: '操作・UI' },
];

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  // 描画ツール
  { id: 'selectPen', label: 'ペン', category: 'tools', defaultBinding: 'b' },
  {
    id: 'selectWatercolor',
    label: '水彩ブラシ',
    category: 'tools',
    defaultBinding: 'w',
  },
  { id: 'selectOil', label: '油彩ブラシ', category: 'tools', defaultBinding: 'o' },
  { id: 'selectEraser', label: '消しゴム', category: 'tools', defaultBinding: 'e' },
  {
    id: 'selectEyedropper',
    label: 'スポイト',
    category: 'tools',
    defaultBinding: 'i',
  },

  // ブラシ調整
  {
    id: 'brushSizeDown',
    label: 'ブラシを細く',
    category: 'brush',
    defaultBinding: '[',
  },
  {
    id: 'brushSizeUp',
    label: 'ブラシを太く',
    category: 'brush',
    defaultBinding: ']',
  },
  {
    id: 'togglePressure',
    label: '筆圧連動 ON/OFF',
    category: 'brush',
    defaultBinding: null,
  },
  {
    id: 'holdStraightLine',
    label: '直線固定（押している間）',
    category: 'brush',
    defaultBinding: 'shift',
  },

  // 観察・表示
  {
    id: 'toggleGrid',
    label: '補助グリッド ON/OFF',
    category: 'view',
    defaultBinding: 'g',
  },
  {
    id: 'toggleFlipH',
    label: '全体左右反転（資料＋描画）',
    category: 'view',
    defaultBinding: 'h',
  },
  {
    id: 'toggleDrawingFlipH',
    label: '描画キャンバスのみ左右反転',
    category: 'view',
    defaultBinding: 'shift+h',
  },
  {
    id: 'rotateDrawingLeft',
    label: '描画キャンバス 左回転 (-15°)',
    category: 'view',
    defaultBinding: null,
  },
  {
    id: 'rotateDrawingRight',
    label: '描画キャンバス 右回転 (+15°)',
    category: 'view',
    defaultBinding: null,
  },
  {
    id: 'resetDrawingRotation',
    label: '描画キャンバス 回転リセット (0°)',
    category: 'view',
    defaultBinding: null,
  },
  {
    id: 'toggleGrayscale',
    label: 'グレースケール表示',
    category: 'view',
    defaultBinding: 'm',
  },
  {
    id: 'toggleLayout',
    label: 'レイアウト切替（左右／上下）',
    category: 'view',
    defaultBinding: null,
  },
  {
    id: 'toggleReferencePane',
    label: '資料キャンバスの表示／非表示',
    category: 'view',
    defaultBinding: null,
  },
  {
    id: 'zoomOut',
    label: '表示倍率 縮小',
    category: 'view',
    defaultBinding: '-',
  },
  {
    id: 'zoomIn',
    label: '表示倍率 拡大',
    category: 'view',
    defaultBinding: '+',
  },
  {
    id: 'zoomReset',
    label: '表示倍率 100%リセット',
    category: 'view',
    defaultBinding: '0',
  },

  // 操作・UI
  { id: 'undo', label: '元に戻す', category: 'workspace', defaultBinding: 'mod+z' },
  {
    id: 'redo',
    label: 'やり直す',
    category: 'workspace',
    defaultBinding: 'mod+y',
  },
  {
    id: 'toggleFocusMode',
    label: 'フォーカスモード（UI切替）',
    category: 'workspace',
    defaultBinding: 'tab',
  },
  {
    id: 'toggleLayerPanel',
    label: 'レイヤーパネル開閉',
    category: 'workspace',
    defaultBinding: null,
  },
  {
    id: 'toggleTimer',
    label: 'タイマー開始／一時停止',
    category: 'workspace',
    defaultBinding: null,
  },
];

export const DEFAULT_SHORTCUTS: ShortcutMap = SHORTCUT_DEFINITIONS.reduce(
  (acc, def) => {
    acc[def.id] = def.defaultBinding;
    return acc;
  },
  {} as ShortcutMap
);

export const SHORTCUT_DEFINITION_MAP: Record<
  ShortcutActionId,
  ShortcutDefinition
> = SHORTCUT_DEFINITIONS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<ShortcutActionId, ShortcutDefinition>
);

const STORAGE_KEY = 'etude-shortcuts-v1';

const MODIFIER_ONLY_KEYS = new Set([
  'Shift',
  'Control',
  'Meta',
  'Alt',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'OS',
  'Dead',
  'Unidentified',
  'Compose',
  'Process',
  'Convert',
  'NonConvert',
  'KanaMode',
  'Hankaku',
  'Zenkaku',
  'Eisu',
]);

const RESERVED_BINDINGS: Record<string, string> = {
  escape: 'Escキーはキャンセル操作専用のため割り当てできません。',
  enter: 'Enterキーは決定操作と競合するため単体では割り当てできません。',
  'mod+w': 'ブラウザのタブを閉じる操作と競合するため割り当てできません。',
  'mod+t': 'ブラウザの新しいタブ操作と競合するため割り当てできません。',
  'mod+n': 'ブラウザの新しいウィンドウ操作と競合するため割り当てできません。',
  'mod+r': 'ページの再読み込み操作と競合するため割り当てできません。',
  'mod+q': 'ブラウザの終了操作と競合するため割り当てできません。',
  'mod+l': 'アドレスバー選択と競合するため割り当てできません。',
  'mod+c': 'クリップボードのコピー操作と競合するため割り当てできません。',
  'mod+v': '資料画像の貼り付け（Ctrl/Cmd+V）と競合するため割り当てできません。',
  'mod+x': 'クリップボードの切り取り操作と競合するため割り当てできません。',
};

const CODE_SYMBOL_FALLBACK: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  IntlYen: '\\',
  IntlBackslash: '\\',
  IntlRo: '_',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  NumpadAdd: '+',
  NumpadSubtract: '-',
  NumpadMultiply: '*',
  NumpadDivide: '/',
};

export function isAltModifierEvent(e: KeyboardEvent): boolean {
  return e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight';
}

export function isShiftModifierEvent(e: KeyboardEvent): boolean {
  return e.key === 'Shift' || e.code === 'ShiftLeft' || e.code === 'ShiftRight';
}

export function isHoldShortcutAction(actionId: ShortcutActionId): boolean {
  return actionId === 'holdStraightLine';
}

export function hasAltComboBinding(shortcuts: ShortcutMap): boolean {
  return SHORTCUT_DEFINITIONS.some((def) => {
    const binding = shortcuts[def.id];
    return typeof binding === 'string' && binding.includes('alt+');
  });
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * KeyboardEvent から正規化済みバインディング文字列（例: "b", "shift+h", "mod+z", "+"）を生成する。
 * 修飾キー単体や判定不能なキーの場合は null を返す。
 */
export function eventToShortcutBinding(e: KeyboardEvent): string | null {
  const mod = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  let shift = e.shiftKey;

  let mainKey: string | null = null;

  if (e.key === 'Escape') {
    mainKey = 'escape';
  } else if (e.key === 'Tab') {
    mainKey = 'tab';
  } else if (e.key === 'Enter') {
    mainKey = 'enter';
  } else if (e.key === ' ' || e.code === 'Space') {
    mainKey = 'space';
  } else if (e.key === 'Backspace') {
    mainKey = 'backspace';
  } else if (e.key === 'Delete') {
    mainKey = 'delete';
  } else if (
    e.key === 'ArrowUp' ||
    e.key === 'ArrowDown' ||
    e.key === 'ArrowLeft' ||
    e.key === 'ArrowRight' ||
    e.key === 'Home' ||
    e.key === 'End' ||
    e.key === 'PageUp' ||
    e.key === 'PageDown'
  ) {
    mainKey = e.key.toLowerCase();
  } else if (/^F([1-9]|1[0-2])$/i.test(e.key)) {
    mainKey = e.key.toLowerCase();
  } else if ((e.key === '+' && !alt) || e.code === 'NumpadAdd') {
    // JIS（Shift+;）およびUS（Shift+=）の両方で一貫して "+" として扱う
    mainKey = '+';
    shift = false;
  } else if (/^[a-zA-Z]$/.test(e.key)) {
    mainKey = e.key.toLowerCase();
  } else if (/^[0-9]$/.test(e.key)) {
    mainKey = e.key;
  } else if (/^Key([A-Z])$/.test(e.code)) {
    // 日本語IME ON（e.key === 'Process'）やMac Option記号/Dead入力時のフォールバック
    mainKey = e.code.slice(3).toLowerCase();
  } else if (/^Digit([0-9])$/.test(e.code)) {
    mainKey = e.code.slice(5);
  } else if (/^Numpad([0-9])$/.test(e.code)) {
    mainKey = e.code.slice(6);
  } else if (
    (e.key === 'Process' || e.key === 'Dead' || alt) &&
    CODE_SYMBOL_FALLBACK[e.code]
  ) {
    // macOSのOption+記号（Deadキーや非ASCII特殊文字変換）およびIME ON時の記号キーを物理キーから復元
    mainKey = CODE_SYMBOL_FALLBACK[e.code];
  } else if (e.key.length === 1 && !MODIFIER_ONLY_KEYS.has(e.key)) {
    const ch = e.key;
    // Shiftによって記号文字自体が変化する場合（例: JISの "_" や "?" 等）はそのまま保持
    if (/[!@#$%^&*()_+{}|:"<>?~]/.test(ch)) {
      mainKey = ch;
      shift = false;
    } else if (/^[\x21-\x7e]$/.test(ch)) {
      mainKey = ch.toLowerCase();
    } else if (CODE_SYMBOL_FALLBACK[e.code]) {
      mainKey = CODE_SYMBOL_FALLBACK[e.code];
    }
  }

  if (!mainKey) return null;

  const parts: string[] = [];
  if (mod) parts.push('mod');
  if (alt) parts.push('alt');
  if (shift) parts.push('shift');
  parts.push(mainKey);
  return parts.join('+');
}

export function validateShortcutBinding(
  binding: string,
  actionId?: ShortcutActionId
): { valid: true } | { valid: false; reason: string } {
  if (binding === 'shift' && actionId && !isHoldShortcutAction(actionId)) {
    return {
      valid: false,
      reason: 'Shift単体は「直線固定（押している間）」専用のため、他の操作には割り当てできません。',
    };
  }
  const reservedReason = RESERVED_BINDINGS[binding];
  if (reservedReason) {
    return { valid: false, reason: reservedReason };
  }
  return { valid: true };
}

function formatSingleKeyToken(token: string, isMac: boolean): string {
  switch (token) {
    case 'mod':
      return isMac ? '⌘' : 'Ctrl';
    case 'alt':
      return isMac ? '⌥' : 'Alt';
    case 'shift':
      return 'Shift';
    case 'tab':
      return 'Tab';
    case 'space':
      return 'Space';
    case 'backspace':
      return isMac ? '⌫' : 'Backspace';
    case 'delete':
      return 'Delete';
    case 'arrowup':
      return '↑';
    case 'arrowdown':
      return '↓';
    case 'arrowleft':
      return '←';
    case 'arrowright':
      return '→';
    case 'home':
      return 'Home';
    case 'end':
      return 'End';
    case 'pageup':
      return 'PgUp';
    case 'pagedown':
      return 'PgDn';
    default:
      if (/^f([1-9]|1[0-2])$/.test(token)) {
        return token.toUpperCase();
      }
      if (/^[a-z]$/.test(token)) {
        return token.toUpperCase();
      }
      return token;
  }
}

/**
 * 保存済みバインディング文字列をUI表示用ラベルへ変換する。
 */
export function formatShortcutBinding(binding: string | null): string {
  if (!binding) return '未割当';
  const isMac = isMacPlatform();

  if (binding === 'alt') {
    return isMac ? '⌥ Option' : 'Alt';
  }

  // "+" 単体または末尾が "++"（例: "mod++"）の場合を正確に分解
  const tokens: string[] = [];
  let rest = binding;
  while (rest.length > 0) {
    if (rest === '+') {
      tokens.push('+');
      break;
    }
    const idx = rest.indexOf('+');
    if (idx === -1) {
      tokens.push(rest);
      break;
    }
    tokens.push(rest.slice(0, idx));
    rest = rest.slice(idx + 1);
  }

  return tokens.map((t) => formatSingleKeyToken(t, isMac)).join(' + ');
}

export function formatTooltipWithShortcut(
  baseLabel: string,
  binding: string | null
): string {
  if (!binding) return baseLabel;
  return `${baseLabel} (${formatShortcutBinding(binding)})`;
}

function isValidStoredBinding(
  value: unknown,
  actionId?: ShortcutActionId
): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return false;
  return validateShortcutBinding(trimmed, actionId).valid;
}

export function loadShortcutMap(): ShortcutMap {
  const result: ShortcutMap = { ...DEFAULT_SHORTCUTS };
  if (typeof window === 'undefined') return result;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return result;

    const usedBindings = new Set<string>();
    for (const def of SHORTCUT_DEFINITIONS) {
      if (Object.prototype.hasOwnProperty.call(parsed, def.id)) {
        const candidate = parsed[def.id];
        if (isValidStoredBinding(candidate, def.id)) {
          result[def.id] = candidate;
        }
      }
    }

    // 万一破損データで重複があった場合は先着優先で重複を解除
    for (const def of SHORTCUT_DEFINITIONS) {
      const b = result[def.id];
      if (!b) continue;
      if (usedBindings.has(b)) {
        result[def.id] = null;
      } else {
        usedBindings.add(b);
      }
    }
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }

  return result;
}

export function saveShortcutMap(map: ShortcutMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Private mode or quota exceeded — ignore safely
  }
}

export function hasCustomShortcuts(map: ShortcutMap): boolean {
  return SHORTCUT_DEFINITIONS.some(
    (def) => map[def.id] !== def.defaultBinding
  );
}
