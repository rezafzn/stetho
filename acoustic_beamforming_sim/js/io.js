'use strict';

function downloadText(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
}

function parseImportedLayout(text, filename) {
    const pts = [];
    const asMm = raw => (Math.abs(raw) > 2 ? raw * 1e-3 : raw);
    if (filename.toLowerCase().endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        const data = JSON.parse(text);
        const rows = Array.isArray(data) ? data : (data.mics || data.positions || data.ports || []);
        for (const row of rows) {
            if (Array.isArray(row)) pts.push({ x: asMm(+row[0]), y: asMm(+row[1]) });
            else pts.push({ x: asMm(+(row.x ?? row.X ?? row.u ?? row.x_m ?? row.x_mm)), y: asMm(+(row.y ?? row.Y ?? row.v ?? row.y_m ?? row.y_mm)) });
        }
    } else {
        const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        for (const line of lines) {
            if (/[A-Za-z]/.test(line) && !/^[-+0-9]/.test(line)) continue;
            const parts = line.split(/[,;\s]+/).filter(Boolean);
            if (parts.length < 2) continue;
            const x = +parts[parts.length >= 3 && Number.isNaN(+parts[0]) ? 1 : 0];
            const y = +parts[parts.length >= 3 && Number.isNaN(+parts[0]) ? 2 : 1];
            if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x: asMm(x), y: asMm(y) });
        }
    }
    return pts.slice(0, MAX_MICS);
}

function exportCsv() {
    const lines = ['id,x_m,y_m,x_mm,y_mm'];
    mics.forEach(m => lines.push(`${m.id},${m.x.toFixed(6)},${m.y.toFixed(6)},${(m.x * 1000).toFixed(3)},${(m.y * 1000).toFixed(3)}`));
    return lines.join('\n') + '\n';
}

function exportJson() {
    return JSON.stringify({
        name: 'Stetho SonicCam layout',
        units: 'm',
        topology: state.topology,
        mics: mics.map(m => ({ id: m.id, x: m.x, y: m.y, z: 0 }))
    }, null, 2);
}

function exportMicgeomXml() {
    const body = mics.map(m => `  <pos Name="Mic ${String(m.id).padStart(2, '0')}">\n    <x>${m.x.toFixed(6)}</x>\n    <y>${m.y.toFixed(6)}</y>\n    <z>0.000000</z>\n  </pos>`).join('\n');
    return `<?xml version="1.0" encoding="utf-8"?>\n<MicArray name="SonicCam-64">\n${body}\n</MicArray>\n`;
}

function exportKicadCsv() {
    const lines = ['Ref,X_mm,Y_mm,Rotation_deg'];
    mics.forEach(m => lines.push(`MK${m.id},${(m.x * 1000).toFixed(3)},${(m.y * 1000).toFixed(3)},0`));
    return lines.join('\n') + '\n';
}

function xzPeak() {
    let maxDb = -1e9, maxIdx = 0;
    for (let i = 0; i < xzGrid.length; i++) {
        if (xzGrid[i] > maxDb) { maxDb = xzGrid[i]; maxIdx = i; }
    }
    const iz = Math.floor(maxIdx / XZ_NX);
    const ix = maxIdx % XZ_NX;
    const { zMin, zMax } = getZBounds();
    const halfW = state.scanWidth / 2;
    return {
        x: -halfW + (ix / (XZ_NX - 1)) * state.scanWidth,
        z: zMax - (iz / (XZ_NZ - 1)) * (zMax - zMin),
        db: maxDb
    };
}

function gridChecksum(grid) {
    let s = 0;
    for (let i = 0; i < grid.length; i++) s += grid[i];
    return s;
}

window.StethoSim = {
    getState: () => ({ ...state, mfgPass: metrics.mfgPass, minCenterMm: metrics.minCenterMm, collisionCount: metrics.collisionCount, nyquistHz: metrics.nyquistHz, mapMsrDb: metrics.mapMsrDb, measBw3dB: metrics.measBw3dB, measBwY3dB: metrics.measBwY3dB }),
    getMics: () => mics.map(m => ({ id: m.id, x: m.x, y: m.y, collision: !!m.collision })),
    xzPeak,
    xyChecksum: () => gridChecksum(xyGrid),
    xzChecksum: () => gridChecksum(xzGrid),
    exportCsv,
    exportJson,
    exportMicgeomXml,
    exportKicadCsv,
    applyPreset,
    runSimulation
};
