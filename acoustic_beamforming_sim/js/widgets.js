'use strict';

// Custom floating dropdowns (DESIGN.md 5.8, inlined for zero-build)
function initCustomSelects(root = document) {
    const CHEVRON_SVG = `<svg class="cselect-chevron" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>`;
    const CHECK_SVG = `<svg class="cselect-check" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-6.5"/></svg>`;
    let activeInstance = null;
    const closeActive = (returnFocus = false) => { if (activeInstance) activeInstance.close(returnFocus); };

    class CustomSelect {
        constructor(select) {
            this.select = select;
            this.isOpen = false;
            this.focusedIndex = -1;
            this.menu = null;
            this.optionButtons = [];

            select.dataset.cselect = '1';
            select.classList.add('cselect-native');
            select.setAttribute('tabindex', '-1');
            select.setAttribute('aria-hidden', 'true');

            this.wrap = document.createElement('div');
            this.wrap.className = 'cselect';

            this.trigger = document.createElement('button');
            this.trigger.type = 'button';
            this.trigger.className = 'cselect-trigger';
            this.trigger.setAttribute('aria-haspopup', 'listbox');
            this.trigger.setAttribute('aria-expanded', 'false');
            if (select.title) this.trigger.title = select.title;

            this.labelEl = document.createElement('span');
            this.labelEl.className = 'cselect-label';
            this.trigger.appendChild(this.labelEl);
            this.trigger.insertAdjacentHTML('beforeend', CHEVRON_SVG);

            select.parentNode.insertBefore(this.wrap, select);
            this.wrap.appendChild(select);
            this.wrap.appendChild(this.trigger);

            this._interceptValueSetter();
            this.syncLabel();
            this.bind();
        }

        _interceptValueSetter() {
            const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
            if (!desc || !desc.get || !desc.set) return;
            const self = this;
            Object.defineProperty(this.select, 'value', {
                configurable: true,
                get() { return desc.get.call(this); },
                set(val) {
                    desc.set.call(this, val);
                    self.syncLabel();
                    if (self.isOpen) self.syncMenuSelection();
                }
            });
        }

        getSelectedText() {
            const opt = this.select.options[this.select.selectedIndex];
            return opt ? opt.textContent.trim() : '';
        }

        syncLabel() {
            this.labelEl.textContent = this.getSelectedText();
        }

        syncMenuSelection() {
            const current = this.select.value;
            this.optionButtons.forEach((btn, idx) => {
                const selected = this.select.options[idx]?.value === current;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-selected', selected ? 'true' : 'false');
            });
        }

        buildMenu() {
            const menu = document.createElement('div');
            menu.className = 'cselect-menu';
            menu.setAttribute('role', 'listbox');
            if (this.select.id) menu.dataset.for = this.select.id;

            this.optionButtons = [];
            Array.from(this.select.options).forEach((opt, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'cselect-option';
                btn.setAttribute('role', 'option');
                const selected = opt.value === this.select.value;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-selected', selected ? 'true' : 'false');
                if (opt.disabled) btn.disabled = true;

                const text = document.createElement('span');
                text.textContent = opt.textContent.trim();
                btn.appendChild(text);
                btn.insertAdjacentHTML('beforeend', CHECK_SVG);

                if (opt.title) {
                    btn.dataset.tooltip = opt.title;
                    btn.addEventListener('pointerenter', () => window.__showUiTooltip && window.__showUiTooltip(btn, false));
                    btn.addEventListener('pointerleave', () => window.__hideUiTooltip && window.__hideUiTooltip());
                }

                btn.addEventListener('pointerenter', () => this.setFocusedIndex(idx));
                btn.addEventListener('click', (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    if (window.__hideUiTooltip) window.__hideUiTooltip();
                    this.choose(idx);
                });

                menu.appendChild(btn);
                this.optionButtons.push(btn);
            });

            this.menu = menu;
            document.body.appendChild(menu);
        }

        positionMenu() {
            if (!this.menu) return;
            const rect = this.trigger.getBoundingClientRect();
            this.menu.style.minWidth = `${Math.max(rect.width, 160)}px`;

            const menuRect = this.menu.getBoundingClientRect();
            const gap = 5;
            const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
            const spaceAbove = rect.top - gap - 8;

            let top;
            if (spaceBelow >= menuRect.height || spaceBelow >= spaceAbove) {
                top = Math.min(rect.bottom + gap, window.innerHeight - menuRect.height - 8);
                this.menu.dataset.side = 'bottom';
            } else {
                top = Math.max(8, rect.top - menuRect.height - gap);
                this.menu.dataset.side = 'top';
            }

            let left = rect.left;
            if (left + menuRect.width > window.innerWidth - 8) {
                left = Math.max(8, window.innerWidth - menuRect.width - 8);
            }

            this.menu.style.top = `${Math.round(top)}px`;
            this.menu.style.left = `${Math.round(left)}px`;
        }

        setFocusedIndex(idx) {
            this.focusedIndex = idx;
            this.optionButtons.forEach((btn, i) => btn.classList.toggle('focused', i === idx));
        }

        open() {
            if (this.isOpen) return;
            if (activeInstance && activeInstance !== this) closeActive(false);

            this.buildMenu();
            this.isOpen = true;
            activeInstance = this;
            this.wrap.classList.add('open');
            this.trigger.setAttribute('aria-expanded', 'true');
            this.positionMenu();

            requestAnimationFrame(() => {
                if (this.menu) this.menu.classList.add('visible');
            });

            this.setFocusedIndex(Math.max(0, this.select.selectedIndex));
        }

        close(returnFocus = false) {
            if (!this.isOpen) return;
            this.isOpen = false;
            if (activeInstance === this) activeInstance = null;
            this.wrap.classList.remove('open');
            this.trigger.setAttribute('aria-expanded', 'false');
            if (this.menu) {
                const m = this.menu;
                this.menu = null;
                m.remove();
            }
            this.optionButtons = [];
            this.focusedIndex = -1;
            if (window.__hideUiTooltip) window.__hideUiTooltip();
            if (returnFocus) this.trigger.focus({ preventScroll: true });
        }

        choose(idx) {
            const opt = this.select.options[idx];
            if (!opt || opt.disabled) return;
            const changed = this.select.value !== opt.value;
            this.select.value = opt.value;
            this.syncLabel();
            this.close(true);
            if (changed) this.select.dispatchEvent(new Event('change', { bubbles: true }));
        }

        bind() {
            this.trigger.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (this.isOpen) this.close(false);
                else this.open();
            });

            this.trigger.addEventListener('keydown', (ev) => {
                const count = this.select.options.length;
                if (!count) return;
                if (ev.key === 'ArrowDown') {
                    ev.preventDefault();
                    if (!this.isOpen) this.open();
                    else this.setFocusedIndex((this.focusedIndex + 1) % count);
                } else if (ev.key === 'ArrowUp') {
                    ev.preventDefault();
                    if (!this.isOpen) this.open();
                    else this.setFocusedIndex((this.focusedIndex - 1 + count) % count);
                } else if (ev.key === 'Home' && this.isOpen) {
                    ev.preventDefault();
                    this.setFocusedIndex(0);
                } else if (ev.key === 'End' && this.isOpen) {
                    ev.preventDefault();
                    this.setFocusedIndex(count - 1);
                } else if ((ev.key === 'Enter' || ev.key === ' ') && this.isOpen) {
                    ev.preventDefault();
                    if (this.focusedIndex >= 0) this.choose(this.focusedIndex);
                } else if (ev.key === 'Escape' && this.isOpen) {
                    ev.preventDefault();
                    this.close(true);
                }
            });

            this.select.addEventListener('change', () => this.syncLabel());
        }
    }

    if (!window.__stethoCSelectGlobals) {
        window.__stethoCSelectGlobals = true;
        document.addEventListener('click', (ev) => {
            if (!activeInstance) return;
            if (activeInstance.wrap.contains(ev.target)) return;
            if (activeInstance.menu && activeInstance.menu.contains(ev.target)) return;
            closeActive(false);
        });
        window.addEventListener('resize', () => closeActive(false));
        window.addEventListener('scroll', (ev) => {
            if (!activeInstance) return;
            const target = ev.target;
            if (activeInstance.menu && activeInstance.menu.contains(target)) return;
            const isPageScroll = target === window || target === document || target === document.documentElement || target === document.body;
            const isTriggerAncestor = target instanceof Node && target.contains(activeInstance.wrap);
            if (isPageScroll || isTriggerAncestor) closeActive(false);
        }, true);
    }

    root.querySelectorAll('select:not([data-cselect])').forEach(el => new CustomSelect(el));
}

// Custom floating tooltips (DESIGN.md 5.10, replaces native OS title popups)
function initTooltips(root = document) {
    let tipEl = null;
    let activeTarget = null;
    let showTimer = null;

    function ensureTip() {
        if (tipEl) return tipEl;
        tipEl = document.createElement('div');
        tipEl.className = 'ui-tooltip';
        tipEl.setAttribute('role', 'tooltip');
        tipEl.id = 'stetho-ui-tooltip';
        document.body.appendChild(tipEl);
        return tipEl;
    }

    function hideTip() {
        clearTimeout(showTimer);
        showTimer = null;
        if (activeTarget) {
            activeTarget.removeAttribute('aria-describedby');
            activeTarget = null;
        }
        if (tipEl) {
            tipEl.classList.remove('visible');
        }
    }

    function positionTip(target) {
        const el = ensureTip();
        const rect = target.getBoundingClientRect();
        const tipRect = el.getBoundingClientRect();
        const gap = 7;
        const spaceAbove = rect.top - gap - 8;
        const spaceBelow = window.innerHeight - rect.bottom - gap - 8;

        let top;
        let side;
        if (spaceAbove >= tipRect.height || spaceAbove >= spaceBelow) {
            top = Math.max(8, rect.top - tipRect.height - gap);
            side = 'top';
        } else {
            top = Math.min(window.innerHeight - tipRect.height - 8, rect.bottom + gap);
            side = 'bottom';
        }

        let left = rect.left + rect.width / 2 - tipRect.width / 2;
        left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));

        el.dataset.side = side;
        el.style.top = `${Math.round(top)}px`;
        el.style.left = `${Math.round(left)}px`;
    }

    function showTip(target, immediate = false) {
        const text = target.dataset.tooltip;
        if (!text) return;
        clearTimeout(showTimer);
        const run = () => {
            const el = ensureTip();
            el.textContent = text;
            el.classList.remove('visible');
            activeTarget = target;
            target.setAttribute('aria-describedby', el.id);
            positionTip(target);
            requestAnimationFrame(() => {
                if (activeTarget === target) el.classList.add('visible');
            });
        };
        if (immediate) run();
        else showTimer = setTimeout(run, 260);
    }

    window.__showUiTooltip = showTip;
    window.__hideUiTooltip = hideTip;

    root.querySelectorAll('[title]').forEach(el => {
        const text = el.getAttribute('title').trim();
        if (!text) return;
        el.dataset.tooltip = text;
        el.removeAttribute('title');
        el.addEventListener('pointerenter', () => showTip(el, false));
        el.addEventListener('pointerleave', hideTip);
        el.addEventListener('focus', () => showTip(el, true));
        el.addEventListener('blur', hideTip);
        el.addEventListener('pointerdown', hideTip);
    });

    if (!window.__stethoTooltipGlobals) {
        window.__stethoTooltipGlobals = true;
        window.addEventListener('scroll', hideTip, true);
        window.addEventListener('resize', hideTip);
        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape') hideTip();
        });
    }
}
