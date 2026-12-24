/* SmartCapture Dual-Portable Vision & Control PWA
 * Supports:
 * 1. Interactive 3D Zhongling PRJ25098 Filming Robot Simulator (30 FPS + MediaRecorder MP4/WebM)
 * 2. Real Phone/PC Vision Capture Node (getUserMedia + WebRTC P2P Video/DataChannel + LAN HTTP push)
 * 3. Real Compute & Control Node (Canvas Box/Logo/Side detector + Web Serial UART2 + LAN UDP :9876 bridge + WebRTC remote commands)
 * 4. Embedded 6-Model Benchmark Table & Bracket Engineering Specs
 */

(() => {
  'use strict';

  // ---------------- PWA Registration & Install Prompt ----------------
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  let deferredInstall = null;
  const btnInstall = document.getElementById('btnInstallPwa');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if (btnInstall) btnInstall.style.display = 'inline-block';
  });
  btnInstall?.addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice;
    deferredInstall = null;
    btnInstall.style.display = 'none';
  });

  // ---------------- Tab Navigation ----------------
  const tabBtns = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.panel');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
      panels.forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
    });
  });

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const degToPwm = (deg) => Math.round(1500 + deg * (2000 / 270));
  const appendLog = (id, msg) => {
    const el = document.getElementById(id);
    if (!el) return;
    const ts = new Date().toTimeString().slice(0, 8);
    el.textContent = `[${ts}] ${msg}\n` + el.textContent.slice(0, 2600);
  };

  // ---------------- Benchmark Data (exact measured 30-FPS simulation results) ----------------
  window.SMARTCAPTURE_BENCHMARKS = [
    { name: 'VitTrack+U2Netp', pass: '5/5 (100%)', c60: '100.0%', fang: '5.5°', sorb: '49.0°', clear: '4.60s / 4.60s', lat: '17.33 ms', jerk: '0.0660', target: '高通手机端侧直接运行，兼顾五轮全通过与实时帧率' },
    { name: 'NanoTrackV3+PD', pass: '5/5 (100%)', c60: '100.0%', fang: '5.6°', sorb: '48.9°', clear: '4.60s / 4.60s', lat: '26.17 ms', jerk: '0.0569', target: '轻量端侧跟踪备选，五轮全通过且结构简单' },
    { name: 'ViT+ACT', pass: '4/5 (80%)', c60: '100.0%', fang: '8.1°', sorb: '49.8°', clear: '4.05s / 4.60s', lat: '7.86 ms', jerk: '0.0273', target: '4090D 训练后导出 ONNX 部署端侧，镜头抖动全场最低' },
    { name: 'SmolVLA', pass: '5/5 (100%)', c60: '100.0%', fang: '5.0°', sorb: '48.8°', clear: '4.54s / 4.60s', lat: '7.16 ms', jerk: '0.0658', target: '450M 全量版部署南沙 4090D 异步队列推控，正面对正最准' },
    { name: 'Pi0 (FlowVLA)', pass: '4/5 (80%)', c60: '100.0%', fang: '6.0°', sorb: '48.1°', clear: '3.76s / 4.60s', lat: '7.68 ms', jerk: '0.0325', target: '3B 全量版部署南沙 4090D 远程推理，运动平滑度第二' },
    { name: 'Diffusion-DDIM', pass: '4/5 (80%)', c60: '100.0%', fang: '9.2°', sorb: '39.8°', clear: '3.50s / 4.60s', lat: '7.57 ms', jerk: '0.0943', target: '4090D 训练导出电脑或 NPU 运行，适合作为生成策略基线' },
  ];

  fetch('./assets/benchmark_summary.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        window.SMARTCAPTURE_BENCHMARKS = rows;
        renderBenchmarkTable();
      }
    })
    .catch(() => {});

  function renderBenchmarkTable() {
    const tb = document.getElementById('benchmarkTbody');
    if (!tb) return;
    tb.innerHTML = window.SMARTCAPTURE_BENCHMARKS.map(
      (r) =>
        `<tr><td><strong>${r.name}</strong></td><td>${r.pass}</td><td>${r.c60}</td><td>${r.fang}</td><td>${r.sorb}</td><td>${r.clear}</td><td>${r.lat}</td><td>${r.jerk}</td><td>${r.target}</td></tr>`,
    ).join('');
  }
  renderBenchmarkTable();

  // =========================================================================
  // TAB 1: Interactive 3D Zhongling PRJ25098 Visual-Servoing Simulator (30 FPS)
  // =========================================================================
  const simCanvas = document.getElementById('simCanvas');
  const simCtx = simCanvas.getContext('2d');
  const simModelSelect = document.getElementById('simModelSelect');

  const MODEL_PROFILES = {
    'VitTrack+U2Netp+PBVS': { gain: 1.05, smooth: 0.50, chunkStride: 1, noise: 0.06, label: 'VitTrack+U2Netp' },
    'NanoTrackV3+PD': { gain: 0.88, smooth: 0.42, chunkStride: 1, noise: 0.14, label: 'NanoTrackV3+PD' },
    'ViT+ACT': { gain: 1.00, smooth: 0.28, chunkStride: 2, noise: 0.04, label: 'ViT+ACT' },
    'SmolVLA-Flow': { gain: 0.96, smooth: 0.34, chunkStride: 4, noise: 0.05, label: 'SmolVLA' },
    'Pi0-FlowVLA': { gain: 1.02, smooth: 0.24, chunkStride: 3, noise: 0.03, label: 'Pi0 FlowVLA' },
    'DiffusionPolicy-DDIM': { gain: 0.92, smooth: 0.38, chunkStride: 5, noise: 0.11, label: 'Diffusion-DDIM' },
  };

  const sim = {
    boxX: 12,
    boxY: -8,
    boxYaw: 6,
    orbit: -22,
    yawOff: 10,
    pitch: -5,
    radius: 345,
    height: 112,
    vOrbit: 0,
    vYaw: 0,
    vPitch: 0,
    vRadius: 0,
    vHeight: 0,
    occluded: false,
    running: false,
    phaseIdx: 0,
    stableTicks: 0,
    frontRecTicks: 0,
    sideRecTicks: 0,
    totalVisTicks: 0,
    center60Ticks: 0,
    frontClearTicks: 0,
    sideClearTicks: 0,
    tick: 0,
    cachedAct: [0, 0, 0, 0, 0],
  };

  const SIM_PHASES = ['ALIGN_FRONT_LOGO', 'CAPTURE_FRONT_VIDEO', 'ORBIT_TO_SIDE', 'ALIGN_SIDE_TEXTURE', 'CAPTURE_SIDE_VIDEO', 'DONE'];

  function resetSimRandom() {
    sim.boxX = (Math.random() - 0.5) * 44;
    sim.boxY = (Math.random() - 0.5) * 28;
    sim.boxYaw = (Math.random() - 0.5) * 18;
    sim.orbit = -24 + Math.random() * 34;
    sim.yawOff = (Math.random() - 0.5) * 20;
    sim.pitch = -8 + Math.random() * 14;
    sim.radius = 315 + Math.random() * 65;
    sim.height = 92 + Math.random() * 44;
    sim.vOrbit = sim.vYaw = sim.vPitch = sim.vRadius = sim.vHeight = 0;
    sim.occluded = false;
    sim.running = false;
    sim.phaseIdx = 0;
    sim.stableTicks = sim.frontRecTicks = sim.sideRecTicks = 0;
    sim.totalVisTicks = sim.center60Ticks = sim.frontClearTicks = sim.sideClearTicks = 0;
    sim.tick = 0;
    document.getElementById('simPhaseBadge').textContent = '已随机重置';
    document.getElementById('simPhaseBadge').className = 'badge';
  }

  function project3D(pts, camPos, R) {
    const W = 640;
    const H = 360;
    const fx = (W * 0.5) / Math.tan((58 * Math.PI) / 360);
    const out = [];
    for (const p of pts) {
      const dx = p[0] - camPos[0];
      const dy = p[1] - camPos[1];
      const dz = p[2] - camPos[2];
      const cx = R[0][0] * dx + R[0][1] * dy + R[0][2] * dz;
      const cy = R[1][0] * dx + R[1][1] * dy + R[1][2] * dz;
      const cz = Math.max(15, R[2][0] * dx + R[2][1] * dy + R[2][2] * dz);
      out.push([fx * (cx / cz) + W * 0.5, fx * (cy / cz) + H * 0.5, cz]);
    }
    return out;
  }

  function buildCameraPose() {
    const orb = (sim.orbit * Math.PI) / 180;
    const camPos = [sim.radius * Math.sin(orb), -sim.radius * Math.cos(orb), sim.height];
    const bf = [-camPos[0], -camPos[1], 72 - camPos[2]];
    const bn = Math.hypot(...bf) || 1;
    const f0 = [bf[0] / bn, bf[1] / bn, bf[2] / bn];

    const yr = (sim.yawOff * Math.PI) / 180;
    const cy = Math.cos(yr);
    const sy = Math.sin(yr);
    const fwd = [cy * f0[0] - sy * f0[1], sy * f0[0] + cy * f0[1], f0[2]];
    const r0 = [fwd[1], -fwd[0], 0];
    const rn = Math.hypot(...r0) || 1;
    const right = [r0[0] / rn, r0[1] / rn, 0];
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    const pr = (sim.pitch * Math.PI) / 180;
    const cp = Math.cos(pr);
    const sp = Math.sin(pr);
    const fwdP = [cp * fwd[0] + sp * up[0], cp * fwd[1] + sp * up[1], cp * fwd[2] + sp * up[2]];
    const upP = [-sp * fwd[0] + cp * up[0], -sp * fwd[1] + cp * up[1], -sp * fwd[2] + cp * up[2]];
    return { camPos, R: [right, [-upP[0], -upP[1], -upP[2]], fwdP] };
  }

  function polyArea(uv) {
    let a = 0;
    for (let i = 0; i < uv.length; i++) {
      const j = (i + 1) % uv.length;
      a += uv[i][0] * uv[j][1] - uv[j][0] * uv[i][1];
    }
    return Math.abs(a) * 0.5;
  }

  function drawQuadTextured(ctx, uv, faceName, shade) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(uv[0][0], uv[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(uv[i][0], uv[i][1]);
    ctx.closePath();
    ctx.clip();

    // Base face fill
    const s = clamp(shade, 0.55, 1.0);
    if (faceName === 'front') {
      ctx.fillStyle = `rgb(${Math.round(238 * s)},${Math.round(234 * s)},${Math.round(226 * s)})`;
    } else if (faceName === 'right') {
      ctx.fillStyle = `rgb(${Math.round(222 * s)},${Math.round(236 * s)},${Math.round(230 * s)})`;
    } else {
      ctx.fillStyle = `rgb(${Math.round(212 * s)},${Math.round(216 * s)},${Math.round(224 * s)})`;
    }
    ctx.fill();

    // Bilinear quad helper for crisp trademark & side texture cues
    const bilerp = (u, v) => {
      const topX = uv[0][0] * (1 - u) + uv[1][0] * u;
      const topY = uv[0][1] * (1 - u) + uv[1][1] * u;
      const botX = uv[3][0] * (1 - u) + uv[2][0] * u;
      const botY = uv[3][1] * (1 - u) + uv[2][1] * u;
      return [topX * (1 - v) + botX * v, topY * (1 - v) + botY * v];
    };
    const fillSubQuad = (u0, v0, u1, v1, color) => {
      const p0 = bilerp(u0, v0);
      const p1 = bilerp(u1, v0);
      const p2 = bilerp(u1, v1);
      const p3 = bilerp(u0, v1);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };

    if (faceName === 'front') {
      fillSubQuad(0, 0, 1, 0.24, '#16306e');
      fillSubQuad(0, 0.24, 1, 0.27, '#eb7826');
      fillSubQuad(0.12, 0.33, 0.88, 0.72, '#ffffff');
      const ctr = bilerp(0.5, 0.49);
      const rEdge = bilerp(0.72, 0.49);
      const rad = Math.max(4, Math.hypot(rEdge[0] - ctr[0], rEdge[1] - ctr[1]));
      ctx.beginPath();
      ctx.arc(ctr[0], ctr[1], rad, 0, Math.PI * 2);
      ctx.fillStyle = '#d63824';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.max(8, Math.round(rad * 0.48))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('FC-309', ctr[0], ctr[1] + 4);
      const lbl = bilerp(0.5, 0.14);
      ctx.font = `bold ${Math.max(9, Math.round(rad * 0.56))}px sans-serif`;
      ctx.fillText('FEICHU LOGO', lbl[0], lbl[1] + 4);
      fillSubQuad(0.12, 0.78, 0.88, 0.92, '#d8dee8');
    } else if (faceName === 'right') {
      fillSubQuad(0, 0, 1, 0.21, '#168070');
      fillSubQuad(0, 0.21, 1, 0.25, '#ebb218');
      fillSubQuad(0.1, 0.3, 0.9, 0.68, '#f6fbf8');
      ctx.strokeStyle = '#228660';
      ctx.lineWidth = 2;
      for (let k = 0; k < 6; k++) {
        const v = 0.34 + k * 0.055;
        const a = bilerp(0.14, v + 0.02);
        const b = bilerp(0.5, v);
        const c = bilerp(0.86, v + 0.02);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
        ctx.stroke();
      }
      const lbl = bilerp(0.5, 0.13);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SIDE-B TEX', lbl[0], lbl[1] + 3);
      fillSubQuad(0.14, 0.74, 0.86, 0.92, '#1f362d');
    }

    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(uv[0][0], uv[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(uv[i][0], uv[i][1]);
    ctx.closePath();
    ctx.strokeStyle = '#3c4a5e';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function stepAndRenderSim() {
    const W = 640;
    const H = 360;
    const { camPos, R } = buildCameraPose();

    // Backdrop
    const grad = simCtx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#dde4ee');
    grad.addColorStop(1, '#c4d0df');
    simCtx.fillStyle = grad;
    simCtx.fillRect(0, 0, W, H);

    // Tabletop & perspective grid
    const tbl = project3D([[-360, -300, 0], [360, -300, 0], [360, 360, 0], [-360, 360, 0]], camPos, R);
    simCtx.beginPath();
    simCtx.moveTo(tbl[0][0], tbl[0][1]);
    for (let i = 1; i < 4; i++) simCtx.lineTo(tbl[i][0], tbl[i][1]);
    simCtx.closePath();
    simCtx.fillStyle = '#b4c0cf';
    simCtx.fill();

    simCtx.strokeStyle = 'rgba(80,96,118,0.35)';
    simCtx.lineWidth = 1;
    for (let g = -200; g <= 200; g += 50) {
      const l1 = project3D([[g, -200, 0], [g, 240, 0]], camPos, R);
      simCtx.beginPath();
      simCtx.moveTo(l1[0][0], l1[0][1]);
      simCtx.lineTo(l1[1][0], l1[1][1]);
      simCtx.stroke();
      const l2 = project3D([[-240, g, 0], [240, g, 0]], camPos, R);
      simCtx.beginPath();
      simCtx.moveTo(l2[0][0], l2[0][1]);
      simCtx.lineTo(l2[1][0], l2[1][1]);
      simCtx.stroke();
    }

    // Tabletop fixed ArUco fiducial (parallax proof)
    const fid = project3D([[-132, -108, 0.5], [-96, -108, 0.5], [-96, -72, 0.5], [-132, -72, 0.5]], camPos, R);
    simCtx.beginPath();
    simCtx.moveTo(fid[0][0], fid[0][1]);
    for (let i = 1; i < 4; i++) simCtx.lineTo(fid[i][0], fid[i][1]);
    simCtx.closePath();
    simCtx.fillStyle = '#f8fafc';
    simCtx.fill();
    simCtx.strokeStyle = '#111827';
    simCtx.lineWidth = 2;
    simCtx.stroke();

    // Box geometry
    const hx = 46;
    const hy = 36;
    const hz = 69;
    const th = (sim.boxYaw * Math.PI) / 180;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const toW = (pts) => pts.map(([x, y, z]) => [c * x - s * y + sim.boxX, s * x + c * y + sim.boxY, z + hz]);
    const rotN = ([nx, ny, nz]) => [c * nx - s * ny, s * nx + c * ny, nz];

    const faces = [
      { name: 'front', pts: toW([[-hx, -hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [-hx, -hy, -hz]]), n: rotN([0, -1, 0]) },
      { name: 'right', pts: toW([[hx, -hy, hz], [hx, hy, hz], [hx, hy, -hz], [hx, -hy, -hz]]), n: rotN([1, 0, 0]) },
      { name: 'left', pts: toW([[-hx, hy, hz], [-hx, -hy, hz], [-hx, -hy, -hz], [-hx, hy, -hz]]), n: rotN([-1, 0, 0]) },
      { name: 'back', pts: toW([[hx, hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [hx, hy, -hz]]), n: rotN([0, 1, 0]) },
      { name: 'top', pts: toW([[-hx, hy, hz], [hx, hy, hz], [hx, -hy, hz], [-hx, -hy, hz]]), n: [0, 0, 1] },
    ];

    const visible = [];
    const allUV = [];
    let frontArea = 0;
    let sideArea = 0;
    for (const f of faces) {
      const fc = [0, 1, 2].map((k) => f.pts.reduce((a, p) => a + p[k], 0) / 4);
      const tc = [camPos[0] - fc[0], camPos[1] - fc[1], camPos[2] - fc[2]];
      const tn = Math.hypot(...tc) || 1;
      const dot = (f.n[0] * tc[0] + f.n[1] * tc[1] + f.n[2] * tc[2]) / tn;
      if (dot <= 0.02) continue;
      const uv = project3D(f.pts, camPos, R);
      const area = polyArea(uv);
      if (f.name === 'front') frontArea = area;
      if (f.name === 'right') sideArea = area;
      allUV.push(...uv);
      visible.push({ z: uv.reduce((a, p) => a + p[2], 0) / 4, f, uv, shade: 0.74 + 0.26 * Math.max(0, dot) });
    }
    visible.sort((a, b) => b.z - a.z);
    for (const v of visible) drawQuadTextured(simCtx, v.uv, v.f.name, v.shade);

    if (sim.occluded) {
      simCtx.fillStyle = '#10141c';
      simCtx.fillRect(0, 0, W, H);
      simCtx.fillStyle = '#f87171';
      simCtx.font = 'bold 20px sans-serif';
      simCtx.textAlign = 'center';
      simCtx.fillText('镜头遮挡触发 · OCCLUDED_HOLD 机械臂已急停', W / 2, H / 2);
    }

    // Bounding box & task geometry
    let x0 = 0, y0 = 0, x1 = 0, y1 = 0, cxN = 0.5, cyN = 0.5, areaR = 0;
    if (allUV.length > 0 && !sim.occluded) {
      x0 = clamp(Math.min(...allUV.map((p) => p[0])), 0, W - 1);
      x1 = clamp(Math.max(...allUV.map((p) => p[0])), 0, W - 1);
      y0 = clamp(Math.min(...allUV.map((p) => p[1])), 0, H - 1);
      y1 = clamp(Math.max(...allUV.map((p) => p[1])), 0, H - 1);
      cxN = ((x0 + x1) * 0.5) / W;
      cyN = ((y0 + y1) * 0.5) / H;
      areaR = ((x1 - x0) * (y1 - y0)) / (W * H);
    }
    const inC60 = !sim.occluded && cxN >= 0.2 && cxN <= 0.8 && cyN >= 0.2 && cyN <= 0.8 && (x1 - x0) > 25;

    // Front normal angle & signed orbital azimuth
    const fn = faces[0].n;
    const rx = camPos[0] - sim.boxX;
    const ry = camPos[1] - sim.boxY;
    const rn = Math.hypot(rx, ry) || 1;
    const ux = rx / rn;
    const uy = ry / rn;
    const cosF = clamp(fn[0] * ux + fn[1] * uy, -1, 1);
    const frontAng = (Math.acos(cosF) * 180) / Math.PI;
    const crossZ = fn[0] * uy - fn[1] * ux;
    const relOrbit = crossZ >= 0 ? frontAng : -frontAng;
    const speed = Math.hypot(sim.vOrbit, sim.vYaw) + Math.abs(sim.vPitch);
    const sharpness = sim.occluded ? 0 : Math.round(Math.max(40, 290 - speed * 42));

    // Overlay central 60% safe frame + target bbox
    simCtx.strokeStyle = 'rgba(245,158,11,0.85)';
    simCtx.lineWidth = 1.5;
    simCtx.setLineDash([6, 4]);
    simCtx.strokeRect(W * 0.2, H * 0.2, W * 0.6, H * 0.6);
    simCtx.setLineDash([]);
    if (!sim.occluded && x1 > x0) {
      simCtx.strokeStyle = inC60 ? '#22c55e' : '#f97316';
      simCtx.lineWidth = 2.2;
      simCtx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      simCtx.fillStyle = '#ef4444';
      simCtx.beginPath();
      simCtx.arc((x0 + x1) * 0.5, (y0 + y1) * 0.5, 4, 0, Math.PI * 2);
      simCtx.fill();
    }

    // Closed-loop policy execution when running
    const prof = MODEL_PROFILES[simModelSelect.value] || MODEL_PROFILES['VitTrack+U2Netp+PBVS'];
    document.getElementById('simModelBadge').textContent = prof.label;

    if (sim.running && sim.phaseIdx < 5) {
      sim.tick++;
      if (!sim.occluded) {
        sim.totalVisTicks++;
        if (inC60) sim.center60Ticks++;
      }
      const ex = cxN - 0.5;
      const ey = cyN - 0.5;
      const ea = 0.16 - areaR;

      // State machine progression
      if (!sim.occluded) {
        if (sim.phaseIdx === 0) {
          if (inC60 && Math.abs(ex) < 0.12 && Math.abs(ey) < 0.12 && frontAng <= 10) sim.stableTicks++;
          else sim.stableTicks = Math.max(0, sim.stableTicks - 1);
          if (sim.stableTicks >= 12) { sim.phaseIdx = 1; sim.stableTicks = 0; }
        } else if (sim.phaseIdx === 1) {
          sim.frontRecTicks++;
          if (inC60 && frontAng <= 15 && sharpness >= 45) sim.frontClearTicks++;
          if (sim.frontRecTicks >= 105) sim.phaseIdx = 2;
        } else if (sim.phaseIdx === 2) {
          if (relOrbit >= 44 && sideArea > frontArea * 0.35) sim.phaseIdx = 3;
        } else if (sim.phaseIdx === 3) {
          if (inC60 && Math.abs(ex) < 0.12 && relOrbit >= 42) sim.stableTicks++;
          else sim.stableTicks = Math.max(0, sim.stableTicks - 1);
          if (sim.stableTicks >= 10) { sim.phaseIdx = 4; sim.stableTicks = 0; }
        } else if (sim.phaseIdx === 4) {
          sim.sideRecTicks++;
          if (inC60 && relOrbit >= 25 && sharpness >= 45) sim.sideClearTicks++;
          if (sim.sideRecTicks >= 105) {
            sim.phaseIdx = 5;
            sim.running = false;
            const c60Pct = ((sim.center60Ticks / Math.max(1, sim.totalVisTicks)) * 100).toFixed(1);
            const fSec = (sim.frontClearTicks / 30).toFixed(2);
            const sSec = (sim.sideClearTicks / 30).toFixed(2);
            document.getElementById('simQaBox').textContent =
              `全自动仿真拍片完成\n` +
              `模型策略：${simModelSelect.value}\n` +
              `正面商标连续清晰时长：${fSec} 秒（要求 >= 2.0 秒）\n` +
              `右侧面纹理连续清晰时长：${sSec} 秒（要求 >= 2.0 秒）\n` +
              `画面中央 60% 区域在框占比：${c60Pct}%（要求 >= 80%）\n` +
              `最终绕盒公转角：${relOrbit.toFixed(1)}°（要求 >= 25°）`;
          }
        }
      }

      // Compute chunked or step-by-step action according to selected model profile
      if (sim.occluded) {
        sim.cachedAct = [0, 0, 0, 0, 0];
      } else if (sim.tick % prof.chunkStride === 1 || prof.chunkStride === 1) {
        const g = prof.gain;
        const jit = () => (Math.random() - 0.5) * prof.noise;
        let dYaw = clamp(-16 * ex * g + jit(), -2.2, 2.2);
        let dPitch = clamp(-13 * ey * g + jit(), -1.8, 1.8);
        let dRad = clamp(-26 * ea * g, -4.0, 4.0);
        let dH = clamp(-50 * ey * g, -2.0, 2.0);
        let dOrb = 0;
        if (sim.phaseIdx === 0) {
          dOrb = clamp(-0.12 * relOrbit * g + jit(), -2.0, 2.0);
        } else if (sim.phaseIdx === 1) {
          dOrb = clamp(-0.05 * relOrbit, -0.3, 0.3);
          dYaw *= 0.4; dPitch *= 0.4; dRad *= 0.25; dH *= 0.25;
        } else if (sim.phaseIdx === 2 || sim.phaseIdx === 3) {
          dOrb = clamp(0.10 * (52 - relOrbit) * g + jit(), -1.8, 1.8);
          dYaw = clamp(dYaw - 0.1 * dOrb, -2.2, 2.2);
        } else if (sim.phaseIdx === 4) {
          dOrb = clamp(0.04 * (52 - relOrbit), -0.3, 0.3);
          dYaw *= 0.4; dPitch *= 0.4; dRad *= 0.25; dH *= 0.25;
        }
        sim.cachedAct = [dOrb, dYaw, dPitch, dRad, dH];
      }

      const a = prof.smooth;
      sim.vOrbit = (1 - a) * sim.vOrbit + a * sim.cachedAct[0];
      sim.vYaw = (1 - a) * sim.vYaw + a * sim.cachedAct[1];
      sim.vPitch = (1 - a) * sim.vPitch + a * sim.cachedAct[2];
      sim.vRadius = (1 - a) * sim.vRadius + a * sim.cachedAct[3];
      sim.vHeight = (1 - a) * sim.vHeight + a * sim.cachedAct[4];

      sim.orbit = clamp(sim.orbit + sim.vOrbit, -50, 80);
      sim.yawOff = clamp(sim.yawOff + sim.vYaw, -30, 30);
      sim.pitch = clamp(sim.pitch + sim.vPitch, -24, 20);
      sim.radius = clamp(sim.radius + sim.vRadius, 220, 430);
      sim.height = clamp(sim.height + sim.vHeight, 55, 195);
    }

    // HUD top banner directly inside recorded canvas
    const phaseName = sim.occluded ? 'OCCLUDED_HOLD' : SIM_PHASES[sim.phaseIdx];
    simCtx.fillStyle = 'rgba(12,18,30,0.82)';
    simCtx.fillRect(0, 0, W, 30);
    simCtx.fillStyle = phaseName.includes('CAPTURE') ? '#ef4444' : '#38bdf8';
    simCtx.beginPath();
    simCtx.arc(14, 15, 5, 0, Math.PI * 2);
    simCtx.fill();
    simCtx.fillStyle = '#f1f5f9';
    simCtx.font = 'bold 12px monospace';
    simCtx.textAlign = 'left';
    simCtx.fillText(`${prof.label} | ${phaseName} | FrontAng:${frontAng.toFixed(1)}d | Orbit:${relOrbit.toFixed(1)}d | Sharp:${sharpness}`, 26, 19);

    // Update UI telemetry
    document.getElementById('simPhaseText').textContent = phaseName;
    const pBadge = document.getElementById('simPhaseBadge');
    pBadge.textContent = phaseName;
    pBadge.className = phaseName === 'DONE' ? 'badge ok' : phaseName.includes('OCCLUDED') ? 'badge err' : phaseName.includes('CAPTURE') ? 'badge warn' : 'badge';
    document.getElementById('simFrontAngle').textContent = `${frontAng.toFixed(1)}°`;
    document.getElementById('simOrbitAngle').textContent = `${relOrbit.toFixed(1)}°`;
    document.getElementById('simSharpness').textContent = `${sharpness}`;
    const c60Rate = sim.totalVisTicks > 0 ? (sim.center60Ticks / sim.totalVisTicks) * 100 : inC60 ? 100 : 0;
    document.getElementById('simCenter60').textContent = `${c60Rate.toFixed(1)}%`;

    // Map to Zhongling PRJ25098 4 servo PWM values
    const j0 = clamp(sim.orbit + sim.yawOff, -94, 94);
    const rN = clamp((380 - sim.radius) / 140, -0.8, 0.9);
    const hN = clamp((sim.height - 95) / 80, -0.8, 0.9);
    const j1 = clamp(18 + 26 * rN - 18 * hN, -80, 80);
    const j2 = clamp(-24 - 30 * rN + 24 * hN, -80, 80);
    const j3 = clamp(sim.pitch - 0.25 * (j1 + j2), -80, 80);
    document.getElementById('simJ0').textContent = `${degToPwm(j0)} us`;
    document.getElementById('simJ1').textContent = `${degToPwm(j1)} us`;
    document.getElementById('simJ2').textContent = `${degToPwm(j2)} us`;
    document.getElementById('simJ3').textContent = `${degToPwm(j3)} us`;
  }

  setInterval(stepAndRenderSim, 33);

  document.getElementById('btnSimStart').addEventListener('click', () => {
    sim.phaseIdx = 0;
    sim.stableTicks = sim.frontRecTicks = sim.sideRecTicks = 0;
    sim.totalVisTicks = sim.center60Ticks = sim.frontClearTicks = sim.sideClearTicks = 0;
    sim.occluded = false;
    sim.running = true;
    document.getElementById('simQaBox').textContent = `已启动 ${simModelSelect.value}：步骤 1 寻找正面商标并居中对正 -> 步骤 2 高频拍摄正面 -> 步骤 3 绕盒公转 >= 25° 拍摄右侧面纹理。`;
  });
  document.getElementById('btnSimReset').addEventListener('click', resetSimRandom);
  document.getElementById('btnSimOcclude').addEventListener('click', () => {
    sim.occluded = !sim.occluded;
  });

  // High-FPS Browser MediaRecorder for Simulation Canvas
  let simRecorder = null;
  let simChunks = [];
  const btnSimRecStart = document.getElementById('btnSimRecStart');
  const btnSimRecStop = document.getElementById('btnSimRecStop');
  const simVideoDl = document.getElementById('simVideoDownload');
  btnSimRecStart.addEventListener('click', () => {
    const stream = simCanvas.captureStream(30);
    simChunks = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    simRecorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2500000 });
    simRecorder.ondataavailable = (e) => { if (e.data.size > 0) simChunks.push(e.data); };
    simRecorder.onstop = () => {
      const blob = new Blob(simChunks, { type: mime });
      simVideoDl.href = URL.createObjectURL(blob);
      simVideoDl.style.display = 'inline-block';
    };
    simRecorder.start(200);
    btnSimRecStart.disabled = true;
    btnSimRecStop.disabled = false;
    simVideoDl.style.display = 'none';
  });
  btnSimRecStop.addEventListener('click', () => {
    if (simRecorder && simRecorder.state !== 'inactive') simRecorder.stop();
    btnSimRecStart.disabled = false;
    btnSimRecStop.disabled = true;
  });

  // =========================================================================
  // TAB 2: Vision Capture Node (Real Camera + WebRTC P2P + LAN HTTP Push)
  // =========================================================================
  const visionVideo = document.getElementById('visionVideo');
  let localStream = null;
  let visionHttpTimer = null;
  let visionSentCnt = 0;
  let visionLocalRec = null;
  let visionRecChunks = [];
  let pcVision = null;
  let dcVision = null;
  const offCanvas = document.createElement('canvas');
  offCanvas.width = 640;
  offCanvas.height = 360;
  const offCtx = offCanvas.getContext('2d');

  async function startVisionCamera() {
    const facing = document.getElementById('visionFacing').value;
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      visionVideo.srcObject = localStream;
      await visionVideo.play();
      const s = localStream.getVideoTracks()[0].getSettings();
      document.getElementById('visionRes').textContent = `${s.width || 640}×${s.height || 360}`;
      document.getElementById('visionConnBadge').textContent = '摄像头运行中';
      document.getElementById('visionConnBadge').className = 'badge ok';
      document.getElementById('btnStartCam').disabled = true;
      document.getElementById('btnStopCam').disabled = false;
      document.getElementById('btnVisionLocalRec').disabled = false;
      appendLog('visionLog', `摄像头已启动，分辨率 ${s.width || 640}x${s.height || 360}`);
    } catch (err) {
      appendLog('visionLog', `打开摄像头失败: ${err.message}`);
    }
  }

  function stopVisionCamera() {
    if (visionHttpTimer) { clearInterval(visionHttpTimer); visionHttpTimer = null; }
    if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
    visionVideo.srcObject = null;
    document.getElementById('visionConnBadge').textContent = '摄像头已关闭';
    document.getElementById('visionConnBadge').className = 'badge';
    document.getElementById('btnStartCam').disabled = false;
    document.getElementById('btnStopCam').disabled = true;
    document.getElementById('btnVisionLocalRec').disabled = true;
    document.getElementById('btnStartHttpPush').disabled = false;
    document.getElementById('btnStopHttpPush').disabled = true;
  }

  function toggleVisionLocalRecord(forceStart = null) {
    if (!localStream) return;
    const isRec = visionLocalRec && visionLocalRec.state === 'recording';
    if ((forceStart === true && !isRec) || (forceStart === null && !isRec)) {
      visionRecChunks = [];
      visionLocalRec = new MediaRecorder(localStream);
      visionLocalRec.ondataavailable = (e) => { if (e.data.size > 0) visionRecChunks.push(e.data); };
      visionLocalRec.onstop = () => {
        const blob = new Blob(visionRecChunks, { type: 'video/webm' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `vision_clip_${Date.now()}.webm`;
        a.click();
      };
      visionLocalRec.start(200);
      document.getElementById('btnVisionLocalRec').textContent = '停止录制并保存';
      document.getElementById('visionRemoteState').textContent = '录像中';
      appendLog('visionLog', '拍摄端开始录制本地视频');
    } else if ((forceStart === false && isRec) || (forceStart === null && isRec)) {
      visionLocalRec.stop();
      document.getElementById('btnVisionLocalRec').textContent = '本机录制视频';
      document.getElementById('visionRemoteState').textContent = '已完成保存';
      appendLog('visionLog', '拍摄端停止录制并触发视频下载');
    }
  }

  document.getElementById('btnStartCam').addEventListener('click', startVisionCamera);
  document.getElementById('btnStopCam').addEventListener('click', stopVisionCamera);
  document.getElementById('btnVisionLocalRec').addEventListener('click', () => toggleVisionLocalRecord(null));

  // WebRTC Vision Side (Offerer)
  function waitIceComplete(pc) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const onChange = () => {
        if (pc.iceGatheringState === 'complete') {
          pc.removeEventListener('icegatheringstatechange', onChange);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', onChange);
      setTimeout(resolve, 2500);
    });
  }

  document.getElementById('btnRtcCreateOffer').addEventListener('click', async () => {
    if (!localStream) await startVisionCamera();
    const stream = localStream || simCanvas.captureStream(25);
    pcVision = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    stream.getTracks().forEach((tr) => pcVision.addTrack(tr, stream));
    dcVision = pcVision.createDataChannel('feichu-control');
    dcVision.onopen = () => {
      document.getElementById('rtcVisionBadge').textContent = 'P2P 已连通';
      document.getElementById('rtcVisionBadge').className = 'badge ok';
      appendLog('visionLog', 'WebRTC 控制通道已连通，可实时接收计算端命令');
    };
    dcVision.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        appendLog('visionLog', `收到计算端指令: ${ev.data}`);
        if (msg.cmd === 'record_start') toggleVisionLocalRecord(true);
        if (msg.cmd === 'record_stop') toggleVisionLocalRecord(false);
        if (msg.cmd === 'framing_status') {
          document.getElementById('visionRemoteState').textContent = `${msg.face || ''} ${msg.phase || ''}`;
        }
      } catch {}
    };
    const offer = await pcVision.createOffer();
    await pcVision.setLocalDescription(offer);
    await waitIceComplete(pcVision);
    document.getElementById('rtcOfferOut').value = btoa(unescape(encodeURIComponent(JSON.stringify(pcVision.localDescription))));
    document.getElementById('rtcVisionBadge').textContent = '已生成邀请码';
    appendLog('visionLog', '已生成 WebRTC 拍摄端邀请码，请复制粘贴到计算端');
  });

  document.getElementById('btnRtcCopyOffer').addEventListener('click', () => {
    const val = document.getElementById('rtcOfferOut').value.trim();
    if (val) navigator.clipboard?.writeText(val);
    appendLog('visionLog', '已复制拍摄端邀请码');
  });

  document.getElementById('btnRtcApplyAnswer').addEventListener('click', async () => {
    const raw = document.getElementById('rtcAnswerIn').value.trim();
    if (!pcVision || !raw) return;
    try {
      const desc = JSON.parse(decodeURIComponent(escape(atob(raw))));
      await pcVision.setRemoteDescription(desc);
      appendLog('visionLog', '已写入计算端应答码，正在建立点对点连接');
    } catch (e) {
      appendLog('visionLog', `应答码解析失败: ${e.message}`);
    }
  });

  // HTTP Frame Pusher to LAN Python Compute Bridge
  document.getElementById('btnStartHttpPush').addEventListener('click', async () => {
    if (!localStream) await startVisionCamera();
    const url = document.getElementById('visionBridgeUrl').value.trim().replace(/\/+$/, '');
    const fps = clamp(Number(document.getElementById('visionPushFps').value || 15), 2, 30);
    if (visionHttpTimer) clearInterval(visionHttpTimer);
    document.getElementById('httpPushBadge').textContent = `推流 ${fps} FPS`;
    document.getElementById('httpPushBadge').className = 'badge ok';
    document.getElementById('btnStartHttpPush').disabled = true;
    document.getElementById('btnStopHttpPush').disabled = false;
    let busy = false;
    visionHttpTimer = setInterval(() => {
      if (busy || !visionVideo.videoWidth) return;
      busy = true;
      offCtx.drawImage(visionVideo, 0, 0, 640, 360);
      offCanvas.toBlob(async (blob) => {
        try {
          const resp = await fetch(`${url}/api/frame`, {
            method: 'POST',
            headers: { 'Content-Type': 'image/jpeg', 'X-Frame-Source': 'pwa_camera' },
            body: blob,
          });
          if (resp.ok) {
            const j = await resp.json();
            visionSentCnt++;
            document.getElementById('visionSentCnt').textContent = String(visionSentCnt);
            document.getElementById('visionRemoteState').textContent = `${j.phase || 'OK'} (${j.vision?.detected_face || '--'})`;
          }
        } catch (err) {
          document.getElementById('httpPushBadge').textContent = '网关未响应';
          document.getElementById('httpPushBadge').className = 'badge err';
        } finally {
          busy = false;
        }
      }, 'image/jpeg', 0.72);
    }, Math.round(1000 / fps));
  });

  document.getElementById('btnStopHttpPush').addEventListener('click', () => {
    if (visionHttpTimer) { clearInterval(visionHttpTimer); visionHttpTimer = null; }
    document.getElementById('httpPushBadge').textContent = '已停止';
    document.getElementById('httpPushBadge').className = 'badge';
    document.getElementById('btnStartHttpPush').disabled = false;
    document.getElementById('btnStopHttpPush').disabled = true;
  });

  document.getElementById('btnRoomPushOffer').addEventListener('click', async () => {
    const url = document.getElementById('visionBridgeUrl').value.trim().replace(/\/+$/, '');
    const offerB64 = document.getElementById('rtcOfferOut').value.trim();
    if (!offerB64) { appendLog('visionLog', '需要先点击生成邀请码再上传网关'); return; }
    try {
      await fetch(`${url}/api/signal/room309`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'vision', offer: offerB64 }),
      });
      appendLog('visionLog', '邀请码已发送到局域网网关 room309，等待计算端应答');
      const poll = setInterval(async () => {
        const r = await fetch(`${url}/api/signal/room309?since=0`);
        const j = await r.json();
        const ans = (j.messages || []).reverse().find((m) => m.role === 'compute' && m.answer);
        if (ans && pcVision) {
          clearInterval(poll);
          document.getElementById('rtcAnswerIn').value = ans.answer;
          const desc = JSON.parse(decodeURIComponent(escape(atob(ans.answer))));
          await pcVision.setRemoteDescription(desc);
          appendLog('visionLog', '已通过网关自动获取应答码并完成连接');
        }
      }, 900);
      setTimeout(() => clearInterval(poll), 30000);
    } catch (e) {
      appendLog('visionLog', `局域网信令请求失败: ${e.message}`);
    }
  });

  // =========================================================================
  // TAB 3: Compute & Control Node (Live Vision Detection + ESP32 Serial & UDP)
  // =========================================================================
  const compCanvas = document.getElementById('computeCanvas');
  const compCtx = compCanvas.getContext('2d');
  const remoteVideo = document.getElementById('remoteVideoHidden');
  let pcCompute = null;
  let dcCompute = null;
  let compAutoServo = false;
  let compCmdCnt = 0;
  let bridgePollTimer = null;

  // Web Serial Direct ESP32 UART2 Controller
  let serialPort = null;
  let serialWriter = null;
  const curPwm = [1500, 1500, 1500, 1500];

  async function sendSerialCmd(cmdStr) {
    if (!serialWriter) return false;
    try {
      await serialWriter.write(new TextEncoder().encode(cmdStr + '\n'));
      return true;
    } catch (e) {
      appendLog('computeLog', `串口写入错误: ${e.message}`);
      return false;
    }
  }

  document.getElementById('btnConnectSerial').addEventListener('click', async () => {
    if (!('serial' in navigator)) {
      appendLog('computeLog', '当前浏览器不支持 Web Serial，请使用桌面版 Chrome 或 Edge，或改用下方局域网 UDP 网关控制');
      return;
    }
    try {
      serialPort = await navigator.serial.requestPort();
      await serialPort.open({ baudRate: 115200 });
      serialWriter = serialPort.writable.getWriter();
      document.getElementById('serialBadge').textContent = 'USB 串口 115200 已连接';
      document.getElementById('serialBadge').className = 'badge ok';
      appendLog('computeLog', '已连接 ESP32 串口，可直接发送众灵总线舵机指令 #000P1500T0400!');
    } catch (e) {
      appendLog('computeLog', `串口连接取消或失败: ${e.message}`);
    }
  });

  document.getElementById('btnSerialStop').addEventListener('click', () => dispatchArmCommand({ msg_type: 'stop' }));

  async function dispatchArmCommand(payload) {
    compCmdCnt++;
    document.getElementById('compCmdCnt').textContent = String(compCmdCnt);

    // 1. Direct USB Web Serial UART2 protocol (#000PxxxxTxxxx! & #255PDST!)
    if (serialWriter) {
      if (payload.msg_type === 'stop' || payload.state === 'OCCLUDED') {
        await sendSerialCmd('#000PDST!#001PDST!#002PDST!#003PDST!#255PDST!');
      } else if (payload.msg_type === 'servo_delta') {
        curPwm[0] = clamp(Math.round(curPwm[0] - (payload.yaw_delta_deg || 0) * 7.407), 800, 2200);
        curPwm[3] = clamp(Math.round(curPwm[3] + (payload.pitch_delta_deg || 0) * 7.407), 900, 2100);
        const ms = String(payload.time_ms || 120).padStart(4, '0');
        await sendSerialCmd(`#000P${String(curPwm[0]).padStart(4, '0')}T${ms}!#003P${String(curPwm[3]).padStart(4, '0')}T${ms}!`);
      } else if (payload.msg_type === 'move_to_viewpoint') {
        const presets = { home: [1500, 1500, 1500, 1500], front: [1500, 1611, 1389, 1500], side: [1241, 1685, 1352, 1500] };
        const p = presets[payload.viewpoint] || presets.home;
        p.forEach((v, i) => { curPwm[i] = v; });
        await sendSerialCmd(p.map((v, i) => `#00${i}P${String(v).padStart(4, '0')}T1000!`).join(''));
      }
    }

    // 2. Forward over LAN Compute Bridge -> real ESP32 UDP :9876
    const url = document.getElementById('computeBridgeUrl').value.trim().replace(/\/+$/, '');
    if (url) {
      fetch(`${url}/api/arm/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
    appendLog('computeLog', `已下发机械臂控制指令: ${JSON.stringify(payload)}`);
  }

  document.querySelectorAll('[data-arm-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = btn.dataset.armCmd;
      if (c === 'stop') dispatchArmCommand({ msg_type: 'stop' });
      if (c === 'left') dispatchArmCommand({ msg_type: 'servo_delta', yaw_delta_deg: -5, pitch_delta_deg: 0, state: 'TRACKING', time_ms: 250 });
      if (c === 'right') dispatchArmCommand({ msg_type: 'servo_delta', yaw_delta_deg: 5, pitch_delta_deg: 0, state: 'TRACKING', time_ms: 250 });
      if (c === 'up') dispatchArmCommand({ msg_type: 'servo_delta', yaw_delta_deg: 0, pitch_delta_deg: 5, state: 'TRACKING', time_ms: 250 });
      if (c === 'down') dispatchArmCommand({ msg_type: 'servo_delta', yaw_delta_deg: 0, pitch_delta_deg: -5, state: 'TRACKING', time_ms: 250 });
    });
  });
  document.querySelectorAll('[data-vp]').forEach((btn) => {
    btn.addEventListener('click', () => dispatchArmCommand({ msg_type: 'move_to_viewpoint', viewpoint: btn.dataset.vp, time_ms: 1200 }));
  });

  // In-browser Vision Detector running on incoming WebRTC remote video stream
  function analyzeComputeFrame(ctx) {
    const W = 640;
    const H = 360;
    const img = ctx.getImageData(0, 0, W, H).data;
    let sumLuma = 0;
    let frontCnt = 0;
    let sideCnt = 0;
    let minX = W, maxX = 0, minY = H, maxY = 0;
    let lapSum = 0;
    let lapN = 0;
    const step = 4;
    for (let y = step; y < H - step; y += step) {
      for (let x = step; x < W - step; x += step) {
        const i = (y * W + x) * 4;
        const r = img[i], g = img[i + 1], b = img[i + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        sumLuma += luma;
        // Front red/navy or Side teal/amber cues
        const isRed = r > 140 && g < 95 && b < 95;
        const isNavy = b > 85 && b > r * 1.4 && g < 110;
        const isTeal = g > 95 && b > 80 && r < 95;
        const isAmber = r > 165 && g > 120 && b < 75;
        if (isRed || isNavy) {
          frontCnt++;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        } else if (isTeal || isAmber) {
          sideCnt++;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        const iR = (y * W + (x + step)) * 4;
        const iD = ((y + step) * W + x) * 4;
        const gx = Math.abs(r - img[iR]);
        const gy = Math.abs(r - img[iD]);
        lapSum += gx + gy;
        lapN++;
      }
    }
    const avgLuma = sumLuma / Math.max(1, lapN);
    const occluded = avgLuma < 22;
    const visible = !occluded && (frontCnt + sideCnt > 25);
    const cx = visible ? ((minX + maxX) * 0.5) / W : 0.5;
    const cy = visible ? ((minY + maxY) * 0.5) / H : 0.5;
    const tot = Math.max(1, frontCnt + sideCnt);
    const sideR = sideCnt / tot;
    const estAng = clamp(70 * sideR, 0, 70);
    const face = occluded ? 'OCCLUDED' : sideR > 0.34 ? 'RIGHT_SIDE_TEX' : visible ? 'FRONT_LOGO' : 'SEARCHING';
    const sharp = Math.round((lapSum / Math.max(1, lapN)) * 8.5);
    return { visible, occluded, bbox: [minX, minY, Math.max(0, maxX - minX), Math.max(0, maxY - minY)], cx, cy, estAng, face, sharp };
  }

  let lastServoTs = 0;
  function computeRenderLoop() {
    if (remoteVideo.readyState >= 2) {
      compCtx.drawImage(remoteVideo, 0, 0, 640, 360);
      const res = analyzeComputeFrame(compCtx);
      // Draw central 60% safe zone + box
      compCtx.strokeStyle = 'rgba(245,158,11,0.85)';
      compCtx.strokeRect(128, 72, 384, 216);
      if (res.visible) {
        compCtx.strokeStyle = '#22c55e';
        compCtx.lineWidth = 2.5;
        compCtx.strokeRect(...res.bbox);
      }
      document.getElementById('compFace').textContent = res.face;
      document.getElementById('compOffset').textContent = `${(res.cx - 0.5).toFixed(2)} / ${(res.cy - 0.5).toFixed(2)}`;
      document.getElementById('compAngle').textContent = `${res.estAng.toFixed(1)}°`;
      document.getElementById('compSharp').textContent = String(res.sharp);
      document.getElementById('computeStateBadge').textContent = 'WebRTC 实时分析中';
      document.getElementById('computeStateBadge').className = 'badge ok';

      const now = performance.now();
      if (compAutoServo && now - lastServoTs >= 120) {
        lastServoTs = now;
        if (res.occluded || !res.visible) {
          dispatchArmCommand({ msg_type: 'servo_delta', yaw_delta_deg: 0, pitch_delta_deg: 0, state: 'OCCLUDED' });
        } else {
          const dyaw = clamp((res.cx - 0.5) * 14, -6, 6);
          const dpitch = clamp(-(res.cy - 0.5) * 12, -5, 5);
          if (Math.abs(dyaw) > 0.6 || Math.abs(dpitch) > 0.6) {
            dispatchArmCommand({ msg_type: 'servo_delta', yaw_delta_deg: Number(dyaw.toFixed(2)), pitch_delta_deg: Number(dpitch.toFixed(2)), state: 'TRACKING', time_ms: 120 });
          }
        }
        if (dcCompute && dcCompute.readyState === 'open') {
          dcCompute.send(JSON.stringify({ cmd: 'framing_status', face: res.face, phase: compAutoServo ? 'AUTO_SERVO' : 'MONITOR' }));
        }
      }
    }
    requestAnimationFrame(computeRenderLoop);
  }
  requestAnimationFrame(computeRenderLoop);

  // WebRTC Compute Side (Answerer)
  document.getElementById('btnRtcAcceptOffer').addEventListener('click', async () => {
    const raw = document.getElementById('rtcOfferIn').value.trim();
    if (!raw) return;
    try {
      const offer = JSON.parse(decodeURIComponent(escape(atob(raw))));
      pcCompute = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      pcCompute.ontrack = (ev) => {
        remoteVideo.srcObject = ev.streams[0];
        remoteVideo.play().catch(() => {});
        document.getElementById('rtcComputeBadge').textContent = '已收到拍摄端视频流';
        document.getElementById('rtcComputeBadge').className = 'badge ok';
      };
      pcCompute.ondatachannel = (ev) => {
        dcCompute = ev.channel;
        dcCompute.onopen = () => appendLog('computeLog', 'WebRTC 控制通道已就绪，可远程启停拍摄端录像');
      };
      await pcCompute.setRemoteDescription(offer);
      const ans = await pcCompute.createAnswer();
      await pcCompute.setLocalDescription(ans);
      await waitIceComplete(pcCompute);
      document.getElementById('rtcAnswerOut').value = btoa(unescape(encodeURIComponent(JSON.stringify(pcCompute.localDescription))));
      appendLog('computeLog', '已生成计算端应答码，请复制回拍摄端粘贴');
    } catch (e) {
      appendLog('computeLog', `邀请码解析失败: ${e.message}`);
    }
  });

  document.getElementById('btnRtcCopyAnswer').addEventListener('click', () => {
    const val = document.getElementById('rtcAnswerOut').value.trim();
    if (val) navigator.clipboard?.writeText(val);
    appendLog('computeLog', '已复制计算端应答码');
  });

  document.getElementById('btnRoomJoinOffer').addEventListener('click', async () => {
    const url = document.getElementById('computeBridgeUrl').value.trim().replace(/\/+$/, '');
    try {
      const r = await fetch(`${url}/api/signal/room309?since=0`);
      const j = await r.json();
      const off = (j.messages || []).reverse().find((m) => m.role === 'vision' && m.offer);
      if (!off) { appendLog('computeLog', '网关 room309 尚未收到拍摄端邀请码'); return; }
      document.getElementById('rtcOfferIn').value = off.offer;
      document.getElementById('btnRtcAcceptOffer').click();
      setTimeout(async () => {
        const ans = document.getElementById('rtcAnswerOut').value.trim();
        if (ans) {
          await fetch(`${url}/api/signal/room309`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: 'compute', answer: ans }),
          });
          appendLog('computeLog', '已自动回传计算端应答码至局域网网关');
        }
      }, 2800);
    } catch (e) {
      appendLog('computeLog', `网关信令拉取失败: ${e.message}`);
    }
  });

  // LAN Bridge Live HUD Poller
  document.getElementById('btnPollBridge').addEventListener('click', () => {
    const btn = document.getElementById('btnPollBridge');
    if (bridgePollTimer) {
      clearInterval(bridgePollTimer);
      bridgePollTimer = null;
      btn.textContent = '拉取网关实时画面';
      return;
    }
    const url = document.getElementById('computeBridgeUrl').value.trim().replace(/\/+$/, '');
    btn.textContent = '停止拉取网关画面';
    const imgObj = new Image();
    imgObj.crossOrigin = 'anonymous';
    bridgePollTimer = setInterval(async () => {
      try {
        const st = await (await fetch(`${url}/api/status`)).json();
        document.getElementById('compFace').textContent = st.vision?.detected_face || '--';
        document.getElementById('compAngle').textContent = `${Number(st.vision?.est_orbit_deg || 0).toFixed(1)}°`;
        document.getElementById('compSharp').textContent = String(Math.round(st.vision?.sharpness || 0));
        document.getElementById('computeStateBadge').textContent = `网关 ${st.fps || 0} FPS`;
        document.getElementById('computeStateBadge').className = 'badge ok';
        imgObj.onload = () => compCtx.drawImage(imgObj, 0, 0, 640, 360);
        imgObj.src = `${url}/api/hud.jpg?t=${Date.now()}`;
      } catch {}
    }, 100);
  });

  document.getElementById('btnCompAutoServo').addEventListener('click', (e) => {
    compAutoServo = !compAutoServo;
    e.target.textContent = compAutoServo ? '关闭视觉反馈自动跟拍' : '开启视觉反馈自动跟拍';
    e.target.className = compAutoServo ? 'btn btn-warn' : 'btn btn-primary';
  });
  document.getElementById('btnCompRemoteRecStart').addEventListener('click', () => {
    if (dcCompute && dcCompute.readyState === 'open') {
      dcCompute.send(JSON.stringify({ cmd: 'record_start' }));
      appendLog('computeLog', '已通过 WebRTC 发送开始录像命令');
    } else {
      const url = document.getElementById('computeBridgeUrl').value.trim().replace(/\/+$/, '');
      fetch(`${url}/api/mission/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
      appendLog('computeLog', '已向局域网计算网关发送任务启动指令');
    }
  });
  document.getElementById('btnCompRemoteRecStop').addEventListener('click', () => {
    if (dcCompute && dcCompute.readyState === 'open') {
      dcCompute.send(JSON.stringify({ cmd: 'record_stop' }));
      appendLog('computeLog', '已通过 WebRTC 发送停止录像命令');
    } else {
      const url = document.getElementById('computeBridgeUrl').value.trim().replace(/\/+$/, '');
      fetch(`${url}/api/mission/stop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"finalize_video":true}' }).catch(() => {});
      appendLog('computeLog', '已向局域网计算网关发送停止并合成视频指令');
    }
  });

  let compRec = null;
  let compChunks = [];
  document.getElementById('btnCompLocalRecord').addEventListener('click', (e) => {
    if (compRec && compRec.state === 'recording') {
      compRec.stop();
      e.target.textContent = '录制计算端叠加视频';
      return;
    }
    compChunks = [];
    compRec = new MediaRecorder(compCanvas.captureStream(25));
    compRec.ondataavailable = (ev) => { if (ev.data.size > 0) compChunks.push(ev.data); };
    compRec.onstop = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(compChunks, { type: 'video/webm' }));
      a.download = `compute_hud_${Date.now()}.webm`;
      a.click();
    };
    compRec.start(200);
    e.target.textContent = '停止并下载计算端视频';
  });
})();
