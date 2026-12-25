'use strict';

window.onload = () => {
    initCustomSelects(document);
    initTooltips(document);
    bindEvents();
    applyPreset('stetho');
};
