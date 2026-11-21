'use strict';
/**
 * Aaim Inline —— 选中即问
 *
 * 设计目标（对齐 Apple Writing Tools 的「零割裂」思·）：
 *   - 不新开窗口、不进应用列表
 *   - 选中任意应用里的文字，按 Ctrl+Alt+A
 *   - 答案以一张玻璃卡片浮在光标旁边
 *   - Esc / 点空白处关闭，点卡片复制
 *
 * 后端固定走本机 Aaim（/bin/aim → http://127.0.0.1:8731/api/chat），
 * Aaim 没起来时退回 ollama qwen3:0.6b，保证离线可用。
 */
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import GioUnix from 'gi://GioUnix';
import Soup from 'gi://Soup';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const CARD_WIDTH = 440;
const INNER_WIDTH = CARD_WIDTH - 40;
const MAX_ANSWER = 1500;
const ASK_TIMEOUT = 120;

export default class AaimInlineExtension extends Extension {
    constructor(metadata) {
        super(metadata);
        this._settings = null;
        this._kbAsk = false;
        this._backdrop = null;
        this._card = null;
        this._grab = null;
        this._answerLabel = null;
        this._hintLabel = null;
        this._proc = null;
        this._outChunks = [];
        this._finished = false;
    }

    enable() {
        log('Aaim Inline: enabling');

        try {
            const schemaDir = this.dir.get_child('schemas');
            const source = Gio.SettingsSchemaSource.new_from_directory(
                schemaDir.get_path(), Gio.SettingsSchemaSource.get_default(), false);
            const obj = source.lookup('org.gnome.shell.extensions.aaim-inline', false);
            if (obj)
                this._settings = new Gio.Settings({settings_schema: obj});
        } catch (e) {
            log('Aaim Inline: schema load failed: ' + e);
        }

        if (this._settings) {
            try {
                Main.wm.addKeybinding('ask-selection', this._settings,
                    Meta.KeyBindingFlags.NONE,
                    Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
                    () => this._onAsk());
                this._kbAsk = true;
                log('Aaim Inline: 快捷键已注册');
            } catch (e) {
                log('Aaim Inline: addKeybinding failed: ' + e);
            }
        }
    }

    disable() {
        log('Aaim Inline: disabling');
        if (this._kbAsk) {
            try { Main.wm.removeKeybinding('ask-selection'); } catch (e) {}
            this._kbAsk = false;
        }
        this._close(true);
        this._settings = null;
    }

    // ---------- 取文字 ----------

    _onAsk() {
        this._readSelection('--primary', (primary) => {
            if (primary) {
                this._ask(primary);
                return;
            }
            this._readSelection('--clipboard', (clip) => {
                if (clip) {
                    this._ask(clip);
                    return;
                }
                this._showCard('没有选中文字', '选中一段文字后再按 Ctrl+Alt+A。', false);
            });
        });
    }

    /** wl-paste 读剪贴板，2 秒超时。 */
    _readSelection(flag, cb) {
        let finished = false;
        const done = (t) => {
            if (finished) return;
            finished = true;
            cb((t || '').trim());
        };
        let timer = null;
        try {
            const res = GLib.spawn_async_with_pipes(null,
                ['wl-paste', '--no-newline', flag], null,
                GLib.SpawnFlags.SEARCH_PATH, null);
            const stdinFd = res[2], stdoutFd = res[3], stderrFd = res[4];
            try { GLib.close(stdinFd); } catch (e) {}
            try { GLib.close(stderrFd); } catch (e) {}

            const chunks = [];
            const stream = new Gio.DataInputStream({
                base_stream: new GioUnix.InputStream({fd: stdoutFd, close_fd: true}),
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
                        if (timer) GLib.source_remove(timer);
                        done(chunks.join('\n'));
                    }
                });
            };
            loop();
        } catch (e) {
            log('Aaim Inline: wl-paste failed: ' + e);
            done('');
            return;
        }
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            timer = null;
            done('');
            return GLib.SOURCE_REMOVE;
        });
    }

    // ---------- 问 Aaim ----------

    _ask(text) {
        const query = text.length > 4000 ? text.slice(0, 4000) : text;
        const preview = query.replace(/\s+/g, ' ').slice(0, 70);
        this._showCard(preview, 'Aaim 正在思考…', true);
        this._runAim(query, (ok, out) => {
            if (!this._card)
                return;
            if (ok && out) {
                this._setAnswer(out);
                this._setHint('点卡片复制 · Esc 关闭');
            } else {
                this._runOllama(query);
            }
        });
    }

    _runAim(query, cb) {
        this._outChunks = [];
        this._finished = false;
        let timer = null;

        const finish = (ok) => {
            if (this._finished) return;
            this._finished = true;
            if (timer) GLib.source_remove(timer);
            const text = this._outChunks.join('\n').trim();
            cb(ok && text.length > 0, text);
        };

        try {
            const res = GLib.spawn_async_with_pipes(null,
                ['/bin/aim', 'newrun', query], null,
                GLib.SpawnFlags.SEARCH_PATH, null);
            this._proc = res[1];
            const stdinFd = res[2], stdoutFd = res[3], stderrFd = res[4];
            try { GLib.close(stdinFd); } catch (e) {}
            try { GLib.close(stderrFd); } catch (e) {}

            const stream = new Gio.DataInputStream({
                base_stream: new GioUnix.InputStream({fd: stdoutFd, close_fd: true}),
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
                        this._outChunks.push(new TextDecoder().decode(line));
                        loop();
                    } else {
                        try { s.close(null); } catch (e) {}
                        finish(true);
                    }
                });
            };
            loop();
        } catch (e) {
            log('Aaim Inline: 启动 /bin/aim 失败: ' + e);
            finish(false);
            return;
        }

        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ASK_TIMEOUT * 1000, () => {
            timer = null;
            finish(false);
            return GLib.SOURCE_REMOVE;
        });
    }

    /** Aaim 不在时退回本地 ollama，保证断网也能用。 */
    _runOllama(query) {
        this._setHint('Aaim 未响应，改用本地模型…');
        const payload = JSON.stringify({
            model: 'qwen3:0.6b',
            prompt: query,
            stream: false,
            think: false,
        });

        let done = false;
        const finish = (text) => {
            if (done) return;
            done = true;
            if (!this._card) return;
            if (text) {
                this._setAnswer(text);
                this._setHint('本地 ollama · 点卡片复制 · Esc 关闭');
            } else {
                this._setAnswer('Aaim 和本地模型都没能回答。');
                this._setHint('Esc 关闭');
            }
        };

        try {
            const session = new Soup.Session({timeout: 90});
            const msg = Soup.Message.new('POST', 'http://localhost:11434/api/generate');
            msg.set_request_body_from_bytes('application/json',
                new GLib.Bytes(new TextEncoder().encode(payload)));
            session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (s, res) => {
                let text = '';
                try {
                    const bytes = s.send_and_read_finish(res);
                    const raw = new TextDecoder().decode(bytes.get_data());
                    const obj = JSON.parse(raw);
                    text = (obj.response || '').trim();
                } catch (e) {
                    log('Aaim Inline: ollama 调用失败: ' + e);
                }
                finish(text);
            });
        } catch (e) {
            log('Aaim Inline: ollama 初始化失败: ' + e);
            finish('');
        }
    }

    // ---------- 卡片 ----------

    _showCard(queryPreview, answer, loading) {
        this._close(true);

        const [px, py] = global.get_pointer();

        this._backdrop = new St.Widget({
            style_class: 'aaim-inline-backdrop',
            reactive: true,
            can_focus: true,
        });
        this._backdrop.set_position(0, 0);
        this._backdrop.set_size(global.stage.width, global.stage.height);
        this._backdrop.connect('button-press-event', () => {
            this._close();
            return Clutter.EVENT_STOP;
        });
        this._backdrop.connect('key-press-event', (actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        Main.uiGroup.add_child(this._backdrop);

        this._card = new St.BoxLayout({
            style_class: 'aaim-inline-card',
            vertical: true,
            reactive: true,
            track_hover: true,
        });
        this._card.set_width(CARD_WIDTH);

        // 头部
        const head = new St.BoxLayout({style_class: 'aaim-inline-head'});
        head.add_child(new St.Icon({
            icon_name: 'face-smile-symbolic',
            icon_size: 14,
            style_class: 'aaim-inline-icon',
        }));
        const title = new St.Label({
            text: 'Aaim',
            style_class: 'aaim-inline-title',
            y_align: St.Align.MIDDLE,
        });
        head.add_child(title);
        this._hintLabel = new St.Label({
            text: loading ? '思考中…' : 'Esc 关闭',
            style_class: 'aaim-inline-hint',
            x_expand: true,
            x_align: St.Align.END,
            y_align: St.Align.MIDDLE,
        });
        head.add_child(this._hintLabel);
        this._card.add_child(head);

        // 问题预览
        const q = new St.Label({
            text: queryPreview,
            style_class: 'aaim-inline-q',
        });
        q.clutter_text.line_wrap = true;
        q.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        q.set_width(INNER_WIDTH);
        this._card.add_child(q);

        this._card.add_child(new St.Widget({style_class: 'aaim-inline-sep'}));

        // 答案
        this._answerLabel = new St.Label({
            text: answer,
            style_class: 'aaim-inline-a',
        });
        this._answerLabel.clutter_text.line_wrap = true;
        this._answerLabel.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        this._answerLabel.set_width(INNER_WIDTH);
        this._card.add_child(this._answerLabel);

        Main.uiGroup.add_child(this._card);
        this._card.connect('button-press-event', () => {
            this._copyAnswer();
            return Clutter.EVENT_STOP;
        });

        // 定位：光标下方，贴边自动翻转/收进屏幕
        const cw = CARD_WIDTH;
        const [, natH] = this._card.get_preferred_height(-1);
        const ch = natH || 120;
        let x = px - Math.round(cw / 2);
        let y = py + 20;
        x = Math.max(10, Math.min(x, global.stage.width - cw - 10));
        if (y + ch > global.stage.height - 10)
            y = Math.max(10, py - ch - 20);
        this._card.set_position(x, y);
        this._card.opacity = 0;
        this._card.ease({
            opacity: 255,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        // 模态：让 Esc 能收到，关闭时立即归还
        try {
            this._grab = Main.pushModal(this._backdrop, {timestamp: global.get_current_time()});
            this._backdrop.grab_key_focus();
        } catch (e) {
            log('Aaim Inline: pushModal failed: ' + e);
            this._grab = null;
        }
    }

    _setAnswer(text) {
        if (!this._answerLabel) return;
        let t = text.trim();
        if (t.length > MAX_ANSWER)
            t = t.slice(0, MAX_ANSWER) + '\n…（已截断，完整内容可在 Aaim 里看）';
        this._answerLabel.set_text(t);
        // 重新居中一次，避免高度变化后超出屏幕
        if (this._card) {
            const [, natH] = this._card.get_preferred_height(-1);
            const [cx, cy] = this._card.get_position();
            const maxY = global.stage.height - (natH || 0) - 10;
            if (cy > maxY)
                this._card.set_position(cx, Math.max(10, maxY));
        }
    }

    _setHint(text) {
        if (this._hintLabel) this._hintLabel.set_text(text);
    }

    _copyAnswer() {
        const text = this._answerLabel ? this._answerLabel.get_text() : '';
        if (!text) return;
        try {
            const cb = St.Clipboard.get_default();
            cb.set_text(St.ClipboardType.CLIPBOARD, text);
            cb.set_text(St.ClipboardType.PRIMARY, text);
            this._setHint('已复制 ✓');
        } catch (e) {
            this._setHint('复制失败');
        }
    }

    _close(immediate = false) {
        if (this._proc) {
            try { GLib.spawn_close_pid(this._proc); } catch (e) {}
            this._proc = null;
        }
        if (this._card) {
            if (immediate) {
                this._card.destroy();
            } else {
                const card = this._card;
                this._card = null;
                card.ease({
                    opacity: 0,
                    duration: 100,
                    mode: Clutter.AnimationMode.EASE_IN_QUAD,
                    onComplete: () => card.destroy(),
                });
            }
            this._card = null;
        }
        if (this._answerLabel) this._answerLabel = null;
        if (this._hintLabel) this._hintLabel = null;

        if (this._grab) {
            try { Main.popModal(this._grab); } catch (e) {}
            this._grab = null;
        }
        if (this._backdrop) {
            this._backdrop.destroy();
            this._backdrop = null;
        }
    }
}
