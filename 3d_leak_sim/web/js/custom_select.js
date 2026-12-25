/**
 * CustomSelect — upgrades native <select> elements to DESIGN.md-styled floating
 * dropdowns while preserving the underlying <select> value, change events,
 * accessibility, and programmatic updates from WebSocket state sync.
 */

const CHEVRON_SVG = `<svg class="cselect-chevron" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>`;
const CHECK_SVG = `<svg class="cselect-check" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-6.5"/></svg>`;

let activeInstance = null;

function closeActive(returnFocus = false) {
  if (activeInstance) activeInstance.close(returnFocus);
}

class CustomSelect {
  constructor(select) {
    this.select = select;
    this.isOpen = false;
    this.focusedIndex = -1;
    this.menu = null;
    this.optionButtons = [];

    // Mark upgraded and visually hide native select (keep in DOM for forms/tests)
    select.dataset.cselect = "1";
    select.classList.add("cselect-native");
    select.setAttribute("tabindex", "-1");
    select.setAttribute("aria-hidden", "true");

    // Compact sizing for inline toolbar selects (e.g. System Log filter, header preset)
    this.compact = !!select.closest(".detect-log-tools, .status-cluster, .preset-inline");

    // Wrapper sits right where the <select> was
    this.wrap = document.createElement("div");
    this.wrap.className = this.compact ? "cselect cselect-compact" : "cselect";

    this.trigger = document.createElement("button");
    this.trigger.type = "button";
    this.trigger.className = "cselect-trigger";
    this.trigger.setAttribute("aria-haspopup", "listbox");
    this.trigger.setAttribute("aria-expanded", "false");
    if (select.title) this.trigger.title = select.title;

    this.labelEl = document.createElement("span");
    this.labelEl.className = "cselect-label";

    this.trigger.appendChild(this.labelEl);
    this.trigger.insertAdjacentHTML("beforeend", CHEVRON_SVG);

    select.parentNode.insertBefore(this.wrap, select);
    this.wrap.appendChild(select);
    this.wrap.appendChild(this.trigger);

    this._interceptValueSetter();
    this.syncLabel();
    this.bind();
  }

  _interceptValueSetter() {
    const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    if (!desc || !desc.get || !desc.set) return;
    const self = this;
    Object.defineProperty(this.select, "value", {
      configurable: true,
      get() {
        return desc.get.call(this);
      },
      set(val) {
        desc.set.call(this, val);
        self.syncLabel();
        if (self.isOpen) self.syncMenuSelection();
      },
    });
  }

  getSelectedText() {
    const opt = this.select.options[this.select.selectedIndex];
    return opt ? opt.textContent.trim() : "";
  }

  syncLabel() {
    this.labelEl.textContent = this.getSelectedText();
  }

  syncMenuSelection() {
    const current = this.select.value;
    this.optionButtons.forEach((btn, idx) => {
      const selected = this.select.options[idx]?.value === current;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-selected", selected ? "true" : "false");
    });
  }

  buildMenu() {
    const menu = document.createElement("div");
    menu.className = "cselect-menu";
    menu.setAttribute("role", "listbox");
    if (this.select.id) menu.dataset.for = this.select.id;

    this.optionButtons = [];
    Array.from(this.select.options).forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cselect-option";
      btn.setAttribute("role", "option");
      const selected = opt.value === this.select.value;
      btn.classList.toggle("selected", selected);
      btn.setAttribute("aria-selected", selected ? "true" : "false");
      if (opt.disabled) btn.disabled = true;

      const text = document.createElement("span");
      text.textContent = opt.textContent.trim();
      btn.appendChild(text);
      btn.insertAdjacentHTML("beforeend", CHECK_SVG);

      btn.addEventListener("pointerenter", () => {
        this.setFocusedIndex(idx);
      });
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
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
    const minW = Math.max(rect.width, 132);
    this.menu.style.minWidth = `${minW}px`;

    // Measure after attaching
    const menuRect = this.menu.getBoundingClientRect();
    const gap = 5;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;

    let top;
    if (spaceBelow >= menuRect.height || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + gap, window.innerHeight - menuRect.height - 8);
      this.menu.dataset.side = "bottom";
    } else {
      top = Math.max(8, rect.top - menuRect.height - gap);
      this.menu.dataset.side = "top";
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
    this.optionButtons.forEach((btn, i) => {
      btn.classList.toggle("focused", i === idx);
    });
  }

  open() {
    if (this.isOpen) return;
    if (activeInstance && activeInstance !== this) closeActive(false);

    this.buildMenu();
    this.isOpen = true;
    activeInstance = this;
    this.wrap.classList.add("open");
    this.trigger.setAttribute("aria-expanded", "true");
    this.positionMenu();

    // Trigger entrance transition on next frame
    requestAnimationFrame(() => {
      if (this.menu) this.menu.classList.add("visible");
    });

    this.setFocusedIndex(Math.max(0, this.select.selectedIndex));
  }

  close(returnFocus = false) {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (activeInstance === this) activeInstance = null;
    this.wrap.classList.remove("open");
    this.trigger.setAttribute("aria-expanded", "false");
    if (this.menu) {
      const m = this.menu;
      this.menu = null;
      m.remove();
    }
    this.optionButtons = [];
    this.focusedIndex = -1;
    if (returnFocus) this.trigger.focus({ preventScroll: true });
  }

  choose(idx) {
    const opt = this.select.options[idx];
    if (!opt || opt.disabled) return;
    const changed = this.select.value !== opt.value;
    this.select.value = opt.value;
    this.syncLabel();
    this.close(true);
    if (changed) {
      this.select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  bind() {
    this.trigger.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (this.isOpen) this.close(false);
      else this.open();
    });

    this.trigger.addEventListener("keydown", (ev) => {
      const count = this.select.options.length;
      if (!count) return;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (!this.isOpen) this.open();
        else this.setFocusedIndex((this.focusedIndex + 1) % count);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (!this.isOpen) this.open();
        else this.setFocusedIndex((this.focusedIndex - 1 + count) % count);
      } else if (ev.key === "Home" && this.isOpen) {
        ev.preventDefault();
        this.setFocusedIndex(0);
      } else if (ev.key === "End" && this.isOpen) {
        ev.preventDefault();
        this.setFocusedIndex(count - 1);
      } else if ((ev.key === "Enter" || ev.key === " ") && this.isOpen) {
        ev.preventDefault();
        if (this.focusedIndex >= 0) this.choose(this.focusedIndex);
      } else if (ev.key === "Escape" && this.isOpen) {
        ev.preventDefault();
        this.close(true);
      }
    });

    this.select.addEventListener("change", () => this.syncLabel());
  }
}

let globalBound = false;
function bindGlobals() {
  if (globalBound) return;
  globalBound = true;
  document.addEventListener("click", (ev) => {
    if (!activeInstance) return;
    if (activeInstance.wrap.contains(ev.target)) return;
    if (activeInstance.menu && activeInstance.menu.contains(ev.target)) return;
    closeActive(false);
  });
  window.addEventListener("resize", () => closeActive(false));
  window.addEventListener(
    "scroll",
    (ev) => {
      if (!activeInstance) return;
      const target = ev.target;
      if (activeInstance.menu && activeInstance.menu.contains(target)) return;
      const isPageScroll =
        target === window ||
        target === document ||
        target === document.documentElement ||
        target === document.body;
      const isTriggerAncestor =
        target instanceof Node && target.contains(activeInstance.wrap);
      if (isPageScroll || isTriggerAncestor) {
        closeActive(false);
      }
    },
    true,
  );
}

export function initCustomSelects(root = document) {
  bindGlobals();
  root.querySelectorAll("select:not([data-cselect])").forEach((el) => {
    new CustomSelect(el);
  });
}
