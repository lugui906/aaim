#!/usr/bin/python3
# -*- coding: utf-8 -*-
"""给 chindows-search 扩展打补丁：新增「选中即问」快捷键。

改 5 处，全部是插入，不删原有逻辑：
  1. 补 Meta / Shell 两个 import
  2. 构造函数里加 _settings / _kbAsk 字段
  3. enable() 里注册快捷键
  4. disable() 里注销快捷键
  5. 新增 askSelection / _askWithText / _expandAndFocus / _runCapture 四个方法
"""
import io
import sys

PATH = "/usr/share/gnome-shell/extensions/chindows-search@chindows.github.io/extension.js"

src = io.open(PATH, encoding="utf-8").read()
orig = src


def sub_once(old, new, label):
    global src
    if new in src:
        print("SKIP (already applied): %s" % label)
        return
    n = src.count(old)
    if n != 1:
        sys.exit("FAIL [%s]: expected 1 occurrence, found %d" % (label, n))
    src = src.replace(old, new, 1)
    print("OK   %s" % label)


# 1) imports
sub_once(
    "import Soup from 'gi://Soup';",
    "import Soup from 'gi://Soup';\n"
    "import Meta from 'gi://Meta';\n"
    "import Shell from 'gi://Shell';",
    "import Meta/Shell",
)

# 2) constructor fields
sub_once(
    "        this._panelButtonPressId = null;\n    }",
    "        this._panelButtonPressId = null;\n"
    "        this._settings = null;\n"
    "        this._kbAsk = false;\n"
    "    }",
    "constructor fields",
)

# 3) register keybinding in enable()
sub_once(
    "        this.isAI = !!this.config.aiMode;\n",
    "        this.isAI = !!this.config.aiMode;\n"
    "\n"
    "        // 「选中即问」全局快捷键：读主选区 -> 直接问 Aaim，结果出在面板下方的菜单里。\n"
    "        try {\n"
    "            const schemaDir = this.dir.get_child('schemas');\n"
    "            const source = Gio.SettingsSchemaSource.new_from_directory(\n"
    "                schemaDir.get_path(), Gio.SettingsSchemaSource.get_default(), false);\n"
    "            const schemaObj = source.lookup('org.gnome.shell.extensions.chindows-search', false);\n"
    "            if (schemaObj)\n"
    "                this._settings = new Gio.Settings({ settings_schema: schemaObj });\n"
    "        } catch (e) {\n"
    "            log('Chindows Search: settings schema load failed: ' + e);\n"
    "        }\n"
    "        if (this._settings) {\n"
    "            try {\n"
    "                Main.wm.addKeybinding('ask-selection', this._settings,\n"
    "                    Meta.KeyBindingFlags.NONE,\n"
    "                    Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,\n"
    "                    () => this.askSelection());\n"
    "                this._kbAsk = true;\n"
    "            } catch (e) {\n"
    "                log('Chindows Search: addKeybinding failed: ' + e);\n"
    "            }\n"
    "        }\n",
    "enable() keybinding",
)

# 4) unregister in disable()
sub_once(
    "    disable() {\n        log('Chindows Search: Disabling');\n",
    "    disable() {\n"
    "        log('Chindows Search: Disabling');\n"
    "\n"
    "        if (this._kbAsk) {\n"
    "            try { Main.wm.removeKeybinding('ask-selection'); } catch (e) {}\n"
    "            this._kbAsk = false;\n"
    "        }\n"
    "        this._settings = null;\n",
    "disable() keybinding",
)

# 5) new methods
METHODS = r'''    /**
     * 选中即问：读主选区（PRIMARY），没有就读普通剪贴板，
     * 然后直接交给 aiSearch。不新开窗口，不抢焦点。
     */
    askSelection() {
        this._readSelection('--primary', (primary) => {
            if (primary) {
                this._askWithText(primary);
                return;
            }
            this._readSelection('--clipboard', (clip) => {
                if (clip) {
                    this._askWithText(clip);
                    return;
                }
                // 什么都没选中：就当普通唤起，让用户自己输
                this._expandAndFocus();
            });
        });
    }

    _expandAndFocus() {
        this.isAI = true;
        if (this.config)
            this.config.aiMode = true;
        this.updateModeUI();
        if (!this.expanded) {
            this.expanded = true;
            this.entryBox.show();
        }
        this.entry.set_text('');
        this.entry.grab_key_focus();
    }

    _askWithText(text) {
        const q = text.length > 3000 ? text.slice(0, 3000) : text;
        this.isAI = true;
        if (this.config)
            this.config.aiMode = true;
        this.updateModeUI();
        if (!this.expanded) {
            this.expanded = true;
            this.entryBox.show();
        }
        // 输入框里只放首行做提示，完整内容照样发给后端
        const preview = q.split('\n')[0].trim();
        this.entry.set_text(preview.length > 60 ? preview.slice(0, 60) + '…' : preview);
        this.aiSearch(q);
    }

    /** 用 wl-paste 读剪贴板；失败/为空都回空串。 */
    _readSelection(flag, cb) {
        let finished = false;
        const done = (t) => {
            if (finished) return;
            finished = true;
            cb((t || '').trim());
        };
        const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            done('');
            return GLib.SOURCE_REMOVE;
        });
        try {
            const res = GLib.spawn_async_with_pipes(null, ['wl-paste', '--no-newline', flag], null,
                GLib.SpawnFlags.SEARCH_PATH, null);
            const stdinFd = res[2], stdoutFd = res[3], stderrFd = res[4];
            try { GLib.close(stdinFd); } catch (e) {}
            try { GLib.close(stderrFd); } catch (e) {}

            const chunks = [];
            const stream = new Gio.DataInputStream({
                base_stream: new GioUnix.InputStream({ fd: stdoutFd, close_fd: true }),
            });
            const loop = () => {
                stream.read_line_async(GLib.PRIORITY_DEFAULT, null, (s, result) => {
                    let line = null;
                    try {
                        [line] = s.read_line_finish(result);
                    } catch (e) {
                        line = null;
                    }
                    if (line) {
                        chunks.push(new TextDecoder().decode(line));
                        loop();
                    } else {
                        try { s.close(null); } catch (e) {}
                        GLib.source_remove(timeout);
                        done(chunks.join('\n'));
                    }
                });
            };
            loop();
        } catch (e) {
            GLib.source_remove(timeout);
            log('Chindows Search: wl-paste failed: ' + e);
            done('');
        }
    }

    toggleExpand() {'''

sub_once("    toggleExpand() {", METHODS, "ask-selection methods")

if src != orig:
    io.open(PATH, "w", encoding="utf-8").write(src)
    print("\n写入完成: %d -> %d 字节" % (len(orig), len(src)))
else:
    print("\n无变化")
