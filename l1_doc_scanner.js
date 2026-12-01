// -*- coding: utf-8 -*-
/**
 * L1 장기요양 문서 스캔 카메라 모듈 v2
 * - 기본 무보정(원본 그대로) + 억지 자동촬영 OFF
 * - DocAligner 딥러닝 서버 모서리 검출 + 온디바이스 폴백
 * - iOS Safari 100% 대응 전체 스테이지 자석 터치(110px) + 상대 이동 + 60fps rAF 크롭 + 상단 돋보기
 * - 아이폰 기본 스캔 PDF 바로 업로드 지원
 */
(function () {
  'use strict';

  const _esc = (s) => {
    if (typeof window.h === 'function') return window.h(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const _orderQuadNorm = (pts) => {
    const arr = (pts || []).slice(0, 4).map((p) => [Number(p[0] || 0), Number(p[1] || 0)]);
    if (arr.length !== 4) return [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]];
    let tl = arr[0], tr = arr[0], br = arr[0], bl = arr[0];
    let minS = 1e9, maxS = -1e9, minD = 1e9, maxD = -1e9;
    for (const p of arr) {
      const s = p[0] + p[1], d = p[0] - p[1];
      if (s < minS) { minS = s; tl = p; }
      if (s > maxS) { maxS = s; br = p; }
      if (d > maxD) { maxD = d; tr = p; }
      if (d < minD) { minD = d; bl = p; }
    }
    return [tl, tr, br, bl];
  };

  const _computeHomography = (srcPts, dstPts) => {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const x = srcPts[i][0], y = srcPts[i][1];
      const u = dstPts[i][0], v = dstPts[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(v);
    }
    const n = 8;
    const M = A.map((row, idx) => row.concat([b[idx]]));
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      }
      const tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
      const div = Math.abs(M[col][col]) < 1e-9 ? 1e-9 : M[col][col];
      for (let j = col; j <= n; j++) M[col][j] /= div;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let j = col; j <= n; j++) M[r][j] -= f * M[col][j];
      }
    }
    return [M[0][n], M[1][n], M[2][n], M[3][n], M[4][n], M[5][n], M[6][n], M[7][n], 1];
  };

  // 경량 온디바이스 4모서리 폴백 (네트워크/서버 미응답 시 사용)
  const _detectQuadOnDevice = (srcEl, swSrc, shSrc, probeCanvas, targetWidth) => {
    if (!swSrc || !shSrc) return { corners: null, confidence: 0 };
    const pw = targetWidth || 200;
    const ph = Math.max(110, Math.round(pw * (shSrc / swSrc)));
    probeCanvas.width = pw;
    probeCanvas.height = ph;
    const pctx = probeCanvas.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(srcEl, 0, 0, pw, ph);
    const d = pctx.getImageData(0, 0, pw, ph).data;
    const n = pw * ph;

    const bt = Math.max(3, Math.round(Math.min(pw, ph) * 0.05));
    let bgR = 0, bgG = 0, bgB = 0, bgCnt = 0, lumSum = 0;
    for (let y = 0, p = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++, p++) {
        const i = p * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        lumSum += (r + g + b) / 3;
        if (y < bt || y >= ph - bt || x < bt || x >= pw - bt) {
          bgR += r; bgG += g; bgB += b; bgCnt++;
        }
      }
    }
    bgR /= (bgCnt || 1); bgG /= (bgCnt || 1); bgB /= (bgCnt || 1);
    const vMin = Math.max(90, Math.min(172, (lumSum / n) * 0.9));

    const rawMask = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const i = p * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const colDist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
      if ((mx >= vMin && (mx - mn) <= 60) || (colDist >= 60 && mx >= 72)) rawMask[p] = 1;
    }

    const dil = new Uint8Array(n);
    for (let y = 1; y < ph - 1; y++) {
      const row = y * pw;
      for (let x = 1; x < pw - 1; x++) {
        const idx = row + x;
        if (rawMask[idx] || rawMask[idx - 1] || rawMask[idx + 1] || rawMask[idx - pw] || rawMask[idx + pw]) dil[idx] = 1;
      }
    }
    const mask = new Uint8Array(n);
    for (let y = 1; y < ph - 1; y++) {
      const row = y * pw;
      for (let x = 1; x < pw - 1; x++) {
        const idx = row + x;
        if (dil[idx] && dil[idx - 1] && dil[idx + 1] && dil[idx - pw] && dil[idx + pw]) mask[idx] = 1;
      }
    }

    const visited = new Uint8Array(n);
    const stack = new Int32Array(n);
    let bestPts = null, bestArea = 0;
    for (let y = 2; y < ph - 2; y += 2) {
      for (let x = 2; x < pw - 2; x += 2) {
        const idx0 = y * pw + x;
        if (!mask[idx0] || visited[idx0]) continue;
        let top = 0, cnt = 0;
        let tlP = idx0, trP = idx0, brP = idx0, blP = idx0;
        let minS = 1e9, maxS = -1e9, minD = 1e9, maxD = -1e9;
        stack[top++] = idx0;
        visited[idx0] = 1;
        while (top > 0) {
          const cur = stack[--top];
          const cy = (cur / pw) | 0;
          const cx = cur - cy * pw;
          cnt++;
          const s = cx + cy, df = cx - cy;
          if (s < minS) { minS = s; tlP = cur; }
          if (s > maxS) { maxS = s; brP = cur; }
          if (df > maxD) { maxD = df; trP = cur; }
          if (df < minD) { minD = df; blP = cur; }
          const nbs = [cur - 1, cur + 1, cur - pw, cur + pw];
          for (let k = 0; k < 4; k++) {
            const nb = nbs[k];
            if (nb >= 0 && nb < n && mask[nb] && !visited[nb]) {
              visited[nb] = 1;
              stack[top++] = nb;
            }
          }
        }
        if (cnt > bestArea && cnt >= n * 0.10 && cnt <= n * 0.92) {
          const toPt = (p) => [
            Math.min(0.99, Math.max(0.01, (p % pw) / pw)),
            Math.min(0.99, Math.max(0.01, ((p / pw) | 0) / ph))
          ];
          const cand = [toPt(tlP), toPt(trP), toPt(brP), toPt(blP)];
          const minEdge = Math.min(
            Math.hypot(cand[1][0] - cand[0][0], cand[1][1] - cand[0][1]),
            Math.hypot(cand[2][0] - cand[1][0], cand[2][1] - cand[1][1]),
            Math.hypot(cand[3][0] - cand[2][0], cand[3][1] - cand[2][1]),
            Math.hypot(cand[0][0] - cand[3][0], cand[0][1] - cand[3][1])
          );
          if (minEdge >= 0.14) {
            bestArea = cnt;
            bestPts = _orderQuadNorm(cand);
          }
        }
      }
    }
    return { corners: bestPts, confidence: bestPts ? 0.45 : 0 };
  };

  window.openDocScannerModal = function (opts) {
    opts = opts || {};
    const titleTxt = opts.title || '문서 스캔';
    const isMultiPage = Boolean(opts.multiPage);
    const prevOv = document.getElementById('hc-doc-scanner-overlay');
    if (prevOv) prevOv.remove();

    const ov = document.createElement('div');
    ov.id = 'hc-doc-scanner-overlay';
    ov.style.cssText = 'position:fixed;inset:0;z-index:100060;background:#0F172A;color:#fff;display:flex;flex-direction:column;user-select:none;-webkit-user-select:none;overscroll-behavior:none;';
    ov.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:#1E293B;border-bottom:1px solid #334155;flex-shrink:0;gap:8px;">
        <b style="font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_esc(titleTxt)}</b>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <button type="button" id="hc-ds-torch" style="display:none;background:#475569;color:#fff;border:0;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;">플래시 OFF</button>
          <button type="button" id="hc-ds-auto-btn" style="background:#475569;color:#fff;border:0;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;">자동촬영 OFF</button>
          <button type="button" id="hc-ds-close" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;">닫기</button>
        </div>
      </div>
      <div id="hc-ds-stage" style="position:relative;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#000;touch-action:none;">
        <div id="hc-ds-live-wrap" style="position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center;">
          <video id="hc-ds-video" autoplay playsinline muted style="max-width:100%;max-height:100%;object-fit:contain;display:block;"></video>
          <svg id="hc-ds-live-svg" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;" viewBox="0 0 1000 1000" preserveAspectRatio="none">
            <g id="hc-ds-static-guide" stroke="rgba(255,255,255,0.58)" stroke-width="5" stroke-linecap="round" fill="none">
              <path d="M 140 210 L 140 130 L 220 130"/>
              <path d="M 780 130 L 860 130 L 860 210"/>
              <path d="M 860 790 L 860 870 L 780 870"/>
              <path d="M 220 870 L 140 870 L 140 790"/>
            </g>
            <polygon id="hc-ds-live-poly" points="" fill="rgba(37,99,235,0.20)" stroke="#38BDF8" stroke-width="5" stroke-linejoin="round" style="display:none;"></polygon>
          </svg>
          <div id="hc-ds-status-pill" style="position:absolute;top:14px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.82);color:#E2E8F0;padding:6px 14px;border-radius:99px;font-size:12.5px;font-weight:800;white-space:nowrap;pointer-events:none;border:1px solid rgba(148,163,184,0.35);">문서를 프레임 안에 맞춰주세요</div>
        </div>
        <div id="hc-ds-crop-wrap" style="display:none;position:relative;max-width:100%;max-height:100%;pointer-events:none;">
          <img id="hc-ds-crop-img" draggable="false" style="display:block;max-width:94vw;max-height:calc(100vh - 205px);object-fit:contain;pointer-events:none;">
          <svg id="hc-ds-crop-svg" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;" viewBox="0 0 1000 1000" preserveAspectRatio="none">
            <polygon id="hc-ds-poly" points="" fill="rgba(37,99,235,0.16)" stroke="#38BDF8" stroke-width="4.5" stroke-linejoin="round"></polygon>
          </svg>
          <div class="hc-ds-hdl" data-idx="0" style="position:absolute;left:0;top:0;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:99px;background:#2563EB;border:3.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.65);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-hdl" data-idx="1" style="position:absolute;left:0;top:0;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:99px;background:#2563EB;border:3.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.65);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-hdl" data-idx="2" style="position:absolute;left:0;top:0;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:99px;background:#2563EB;border:3.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.65);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-hdl" data-idx="3" style="position:absolute;left:0;top:0;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:99px;background:#2563EB;border:3.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.65);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-edge-hdl" data-edge="0" style="position:absolute;left:0;top:0;width:30px;height:14px;margin:-7px 0 0 -15px;border-radius:99px;background:#38BDF8;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.55);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-edge-hdl" data-edge="1" style="position:absolute;left:0;top:0;width:14px;height:30px;margin:-15px 0 0 -7px;border-radius:99px;background:#38BDF8;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.55);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-edge-hdl" data-edge="2" style="position:absolute;left:0;top:0;width:30px;height:14px;margin:-7px 0 0 -15px;border-radius:99px;background:#38BDF8;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.55);pointer-events:none;will-change:transform;"></div>
          <div class="hc-ds-edge-hdl" data-edge="3" style="position:absolute;left:0;top:0;width:14px;height:30px;margin:-15px 0 0 -7px;border-radius:99px;background:#38BDF8;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.55);pointer-events:none;will-change:transform;"></div>
        </div>
        <canvas id="hc-ds-loupe" width="120" height="120" style="display:none;position:absolute;top:14px;left:14px;width:120px;height:120px;border-radius:99px;border:3px solid #F97316;box-shadow:0 8px 24px rgba(0,0,0,.78);pointer-events:none;z-index:12;background:#0F172A;"></canvas>
        <canvas id="hc-ds-canvas" style="display:none;max-width:100%;max-height:100%;object-fit:contain;"></canvas>
        <img id="hc-ds-res-img" style="display:none;max-width:100%;max-height:100%;object-fit:contain;background:#fff;">
        <div id="hc-ds-rot-badge" style="display:none;position:absolute;top:12px;left:50%;transform:translateX(-50%);background:rgba(15,118,110,0.92);color:#fff;padding:5px 12px;border-radius:99px;font-size:12px;font-weight:800;white-space:nowrap;pointer-events:none;z-index:11;box-shadow:0 2px 8px rgba(0,0,0,.35);"></div>
        <div id="hc-ds-busy" style="display:none;position:absolute;inset:0;background:rgba(15,23,42,0.72);align-items:center;justify-content:center;font-size:15px;font-weight:900;z-index:15;">처리 중...</div>
        <div id="hc-ds-fallback" style="display:none;flex-direction:column;align-items:center;gap:12px;padding:24px;text-align:center;">
          <div style="font-size:14px;color:#E2E8F0;line-height:1.55;">아이폰 기본 카메라·파일(스캔 PDF) 또는 앨범에서 선택하면<br>모서리를 맞춰 바로 업로드할 수 있습니다.</div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
            <label class="btn btn-pri" style="padding:12px 18px;font-size:14px;font-weight:900;cursor:pointer;background:#2563EB;border-color:#2563EB;">기본카메라 촬영<input type="file" id="hc-ds-file-fb" accept="image/*" capture="environment" style="display:none;"></label>
            <label class="btn" style="padding:12px 18px;font-size:14px;font-weight:800;cursor:pointer;background:#334155;color:#fff;border-color:#475569;">앨범 · PDF 선택<input type="file" id="hc-ds-file-fb-album" accept="image/*,application/pdf" style="display:none;"></label>
          </div>
        </div>
      </div>
      <div id="hc-ds-live-bar" style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;background:#1E293B;border-top:1px solid #334155;flex-shrink:0;">
        <button type="button" id="hc-ds-live-submit-all" style="display:none;width:100%;background:#15803D;color:#fff;border:0;border-radius:10px;padding:10px;font-size:14px;font-weight:900;cursor:pointer;">담긴 0장 바로 제출</button>
        <div style="display:flex;gap:8px;justify-content:center;align-items:center;">
          <label style="background:#334155;color:#fff;border-radius:10px;padding:11px 12px;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;">앨범·PDF<input type="file" id="hc-ds-file-pick" accept="image/*,application/pdf" style="display:none;"></label>
          <button type="button" id="hc-ds-snap" style="background:#16A34A;color:#fff;border:0;border-radius:10px;padding:11px 22px;font-size:15px;font-weight:900;cursor:pointer;white-space:nowrap;flex:1;max-width:170px;">촬영하기</button>
          <label style="background:#2563EB;color:#fff;border-radius:10px;padding:11px 12px;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;">기본카메라<input type="file" id="hc-ds-native-cam" accept="image/*" capture="environment" style="display:none;"></label>
        </div>
      </div>
      <div id="hc-ds-crop-bar" style="display:none;gap:8px;padding:10px 12px;background:#1E293B;border-top:1px solid #334155;flex-shrink:0;flex-direction:column;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <div id="hc-ds-crop-hint" style="font-size:11.5px;color:#93C5FD;font-weight:700;">모서리 바깥쪽을 눌러도 바로 잡힙니다</div>
          <div style="display:flex;gap:5px;flex-shrink:0;">
            <button type="button" id="hc-ds-crop-auto" style="background:#334155;color:#E2E8F0;border:1px solid #475569;border-radius:7px;padding:5px 8px;font-size:11.5px;font-weight:800;cursor:pointer;">자동 맞춤</button>
            <button type="button" id="hc-ds-crop-full" style="background:#334155;color:#E2E8F0;border:1px solid #475569;border-radius:7px;padding:5px 8px;font-size:11.5px;font-weight:800;cursor:pointer;">전체 선택</button>
            <button type="button" id="hc-ds-crop-skip" style="background:#0F766E;color:#fff;border:0;border-radius:7px;padding:5px 9px;font-size:11.5px;font-weight:800;cursor:pointer;">크롭 없이 원본 사용</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" id="hc-ds-crop-retake" style="flex:1;background:#475569;color:#fff;border:0;border-radius:10px;padding:11px;font-size:14px;font-weight:800;cursor:pointer;">다시 촬영</button>
          <button type="button" id="hc-ds-crop-go" style="flex:1.6;background:#2563EB;color:#fff;border:0;border-radius:10px;padding:11px;font-size:14.5px;font-weight:900;cursor:pointer;">완료 (평탄화)</button>
        </div>
      </div>
      <div id="hc-ds-edit-bar" style="display:none;flex-direction:column;gap:8px;padding:10px 14px;background:#1E293B;border-top:1px solid #334155;flex-shrink:0;">
        <div id="hc-ds-pages-strip" style="display:none;gap:8px;overflow-x:auto;padding:2px 0 4px;align-items:center;"></div>
        <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;">
          <button type="button" class="hc-ds-mode-btn" data-mode="orig" style="background:#2563EB;color:#fff;border:0;border-radius:8px;padding:7px 11px;font-size:12.5px;font-weight:900;cursor:pointer;">원본 그대로</button>
          <button type="button" class="hc-ds-mode-btn" data-mode="magic" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:7px 11px;font-size:12.5px;font-weight:800;cursor:pointer;">밝게 보정</button>
          <button type="button" class="hc-ds-mode-btn" data-mode="bw" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:7px 11px;font-size:12.5px;font-weight:800;cursor:pointer;">흑백 문서</button>
          <button type="button" id="hc-ds-rot" style="background:#475569;color:#fff;border:0;border-radius:8px;padding:7px 11px;font-size:12.5px;font-weight:800;cursor:pointer;">90° 회전</button>
          <button type="button" id="hc-ds-back-crop" style="background:#475569;color:#fff;border:0;border-radius:8px;padding:7px 11px;font-size:12.5px;font-weight:800;cursor:pointer;">모서리 조정</button>
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" id="hc-ds-retake" style="flex:1;background:#475569;color:#fff;border:0;border-radius:10px;padding:11px;font-size:13.5px;font-weight:800;cursor:pointer;">다시 촬영</button>
          ${isMultiPage ? '<button type="button" id="hc-ds-add-next" style="flex:1.25;background:#2563EB;color:#fff;border:0;border-radius:10px;padding:11px;font-size:13.5px;font-weight:900;cursor:pointer;">+ 다음 장 추가</button>' : ''}
          <button type="button" id="hc-ds-use" style="flex:1.4;background:#16A34A;color:#fff;border:0;border-radius:10px;padding:11px;font-size:14px;font-weight:900;cursor:pointer;">${isMultiPage ? '1장 제출하기' : '이 스캔본 사용'}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    let stream = null;
    let srcCanvas = null;
    let loupeSrcCanvas = null;
    let srcRawDataUrl = '';
    let resultDataUrl = '';
    let corners = [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]];
    let rotDeg = 0;
    let scanMode = 'orig'; // 기본 무보정 (원본 그대로)
    let autoSnapOn = false; // 억지 자동촬영 OFF 기본
    let torchOn = false;
    let liveTimer = null;
    let livePrevCorners = null;
    let liveStableCnt = 0;
    let isLiveActive = true;
    const capturedPages = [];

    const pagesStripEl = document.getElementById('hc-ds-pages-strip');
    const liveSubmitAllBtn = document.getElementById('hc-ds-live-submit-all');
    const useBtn = document.getElementById('hc-ds-use');
    const addNextBtn = document.getElementById('hc-ds-add-next');

    const renderMultiPageUi = () => {
      if (!isMultiPage) return;
      const cnt = capturedPages.length;
      if (liveSubmitAllBtn) {
        if (cnt > 0) {
          liveSubmitAllBtn.style.display = 'block';
          liveSubmitAllBtn.textContent = `담긴 ${cnt}장 바로 제출하기`;
        } else {
          liveSubmitAllBtn.style.display = 'none';
        }
      }
      if (useBtn) {
        const totalWithCurrent = cnt + (resultDataUrl ? 1 : 0);
        useBtn.textContent = `${Math.max(1, totalWithCurrent)}장 제출하기`;
      }
      if (pagesStripEl) {
        if (cnt === 0) {
          pagesStripEl.style.display = 'none';
          pagesStripEl.innerHTML = '';
        } else {
          pagesStripEl.style.display = 'flex';
          pagesStripEl.innerHTML = capturedPages.map((pg, idx) => `
            <div style="position:relative;flex-shrink:0;width:44px;height:56px;border-radius:6px;overflow:hidden;border:1.5px solid #60A5FA;background:#0F172A;">
              <img src="${pg.dataUrl}" style="width:100%;height:100%;object-fit:cover;display:block;">
              <span style="position:absolute;left:2px;top:2px;background:rgba(15,23,42,0.85);color:#fff;font-size:10px;font-weight:900;padding:1px 4px;border-radius:4px;">${idx + 1}</span>
              <button type="button" data-rm-idx="${idx}" style="position:absolute;right:1px;top:1px;width:16px;height:16px;border-radius:99px;border:0;background:rgba(220,38,38,0.92);color:#fff;font-size:10px;font-weight:900;line-height:16px;padding:0;cursor:pointer;">×</button>
            </div>
          `).join('');
          pagesStripEl.querySelectorAll('[data-rm-idx]').forEach((btn) => {
            btn.onclick = () => {
              const i = Number(btn.getAttribute('data-rm-idx'));
              if (!Number.isNaN(i) && i >= 0 && i < capturedPages.length) {
                capturedPages.splice(i, 1);
                renderMultiPageUi();
              }
            };
          });
        }
      }
    };

    const dataUrlToScanFile = async (dUrl, pageNo) => {
      const blob = await (await fetch(dUrl)).blob();
      const fname = `doc_scan_${Date.now()}_p${pageNo}.jpg`;
      return new File([blob], fname, { type: 'image/jpeg' });
    };

    const submitAllPagesAndClose = async () => {
      const files = capturedPages.map((p) => p.file);
      const urls = capturedPages.map((p) => p.dataUrl);
      if (!files.length) return;
      closeAll();
      if (typeof opts.onCaptureMulti === 'function') {
        opts.onCaptureMulti(files, urls);
      } else if (typeof opts.onCapture === 'function') {
        for (let i = 0; i < files.length; i++) opts.onCapture(files[i], urls[i]);
      }
    };

    const stageEl = document.getElementById('hc-ds-stage');
    const liveWrap = document.getElementById('hc-ds-live-wrap');
    const video = document.getElementById('hc-ds-video');
    const livePoly = document.getElementById('hc-ds-live-poly');
    const staticGuide = document.getElementById('hc-ds-static-guide');
    const statusPill = document.getElementById('hc-ds-status-pill');
    const autoBtn = document.getElementById('hc-ds-auto-btn');
    const torchBtn = document.getElementById('hc-ds-torch');
    const cropWrap = document.getElementById('hc-ds-crop-wrap');
    const cropImg = document.getElementById('hc-ds-crop-img');
    const cropPoly = document.getElementById('hc-ds-poly');
    const loupeEl = document.getElementById('hc-ds-loupe');
    const outCanvas = document.getElementById('hc-ds-canvas');
    const resImg = document.getElementById('hc-ds-res-img');
    const rotBadge = document.getElementById('hc-ds-rot-badge');
    const busyEl = document.getElementById('hc-ds-busy');
    const fbBox = document.getElementById('hc-ds-fallback');
    const liveBar = document.getElementById('hc-ds-live-bar');
    const cropBar = document.getElementById('hc-ds-crop-bar');
    const editBar = document.getElementById('hc-ds-edit-bar');

    const cornerHdls = Array.from(ov.querySelectorAll('.hc-ds-hdl'));
    const edgeHdls = Array.from(ov.querySelectorAll('.hc-ds-edge-hdl'));

    let dragRafId = 0;
    let liveRafId = 0;
    const stopLiveTrack = () => {
      isLiveActive = false;
      if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
      if (liveRafId) { cancelAnimationFrame(liveRafId); liveRafId = 0; }
    };
    const stopStream = () => {
      stopLiveTrack();
      if (stream) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
        stream = null;
      }
    };
    const closeAll = () => {
      stopStream();
      if (dragRafId) { cancelAnimationFrame(dragRafId); dragRafId = 0; }
      ov.remove();
    };
    document.getElementById('hc-ds-close').onclick = closeAll;

    autoBtn.onclick = () => {
      autoSnapOn = !autoSnapOn;
      autoBtn.textContent = autoSnapOn ? '자동촬영 ON' : '자동촬영 OFF';
      autoBtn.style.background = autoSnapOn ? '#2563EB' : '#475569';
      liveStableCnt = 0;
      statusPill.textContent = autoSnapOn ? '문서를 비추면 자동 촬영됩니다' : '문서를 맞춘 뒤 촬영하기를 누르세요';
    };

    torchBtn.onclick = async () => {
      if (!stream) return;
      const tr = stream.getVideoTracks && stream.getVideoTracks()[0];
      if (!tr || !tr.applyConstraints) return;
      torchOn = !torchOn;
      try {
        await tr.applyConstraints({ advanced: [{ torch: torchOn }] });
        torchBtn.textContent = torchOn ? '플래시 ON' : '플래시 OFF';
        torchBtn.style.background = torchOn ? '#D97706' : '#475569';
      } catch (_) {
        torchOn = false;
      }
    };

    const drawLiveQuad = (pts) => {
      if (!pts || pts.length !== 4 || !video.videoWidth || !video.videoHeight) {
        livePoly.style.display = 'none';
        return;
      }
      const vr = video.getBoundingClientRect();
      const wr = liveWrap.getBoundingClientRect();
      if (!vr.width || !vr.height || !wr.width || !wr.height) return;
      const vRatio = video.videoWidth / video.videoHeight;
      const bRatio = vr.width / vr.height;
      let dispW = vr.width, dispH = vr.height, offX = 0, offY = 0;
      if (vRatio > bRatio) {
        dispH = vr.width / vRatio;
        offY = (vr.height - dispH) / 2;
      } else {
        dispW = vr.height * vRatio;
        offX = (vr.width - dispW) / 2;
      }
      const mapped = pts.map((p) => {
        const px = (vr.left + offX - wr.left + p[0] * dispW) / wr.width * 1000;
        const py = (vr.top + offY - wr.top + p[1] * dispH) / wr.height * 1000;
        return `${Math.round(px)},${Math.round(py)}`;
      }).join(' ');
      livePoly.setAttribute('points', mapped);
      livePoly.style.display = 'block';
    };

    // ===== iOS Safari 100% 대응 전체 스테이지 자석 터치 + 상대 이동 + 60fps rAF 크롭 =====
    let cachedRect = null;
    let dragMode = ''; // 'corner' | 'edge'
    let dragIdx = -1;
    let dragStartClient = null;
    let dragOrigCorner = null;
    let dragOrigEdge = null;
    let dragDirty = false;
    let activeFocusNorm = null;

    const refreshCropRect = () => {
      const r = cropImg.getBoundingClientRect();
      if (r && r.width > 10 && r.height > 10) cachedRect = r;
    };

    const setHandleHighlight = (mode, idx) => {
      for (let i = 0; i < 4; i++) {
        cornerHdls[i].style.background = (mode === 'corner' && idx === i) ? '#F97316' : '#2563EB';
        edgeHdls[i].style.background = (mode === 'edge' && idx === i) ? '#F97316' : '#38BDF8';
      }
    };

    const drawCropOverlayFast = () => {
      if (!cachedRect) refreshCropRect();
      const w = cachedRect ? cachedRect.width : cropImg.clientWidth;
      const h = cachedRect ? cachedRect.height : cropImg.clientHeight;
      if (!w || !h) return;

      cropPoly.setAttribute('points', corners.map((p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`).join(' '));
      for (let i = 0; i < 4; i++) {
        const pt = corners[i] || [0.5, 0.5];
        cornerHdls[i].style.transform = `translate3d(${(pt[0] * w).toFixed(1)}px, ${(pt[1] * h).toFixed(1)}px, 0)`;
        const pA = corners[i], pB = corners[(i + 1) % 4];
        const mx = (pA[0] + pB[0]) * 0.5 * w;
        const my = (pA[1] + pB[1]) * 0.5 * h;
        edgeHdls[i].style.transform = `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0)`;
      }
    };

    const drawLoupeFast = (nx, ny) => {
      if (!loupeEl || !loupeSrcCanvas) return;
      const lw = 120, lh = 120;
      const lctx = loupeEl.getContext('2d');
      lctx.clearRect(0, 0, lw, lh);
      const sx = nx * loupeSrcCanvas.width;
      const sy = ny * loupeSrcCanvas.height;
      const patch = Math.max(48, Math.round(Math.min(loupeSrcCanvas.width, loupeSrcCanvas.height) * 0.14));
      lctx.fillStyle = '#0F172A';
      lctx.fillRect(0, 0, lw, lh);
      lctx.drawImage(loupeSrcCanvas, sx - patch / 2, sy - patch / 2, patch, patch, 0, 0, lw, lh);
      lctx.strokeStyle = '#F97316';
      lctx.lineWidth = 1.6;
      lctx.beginPath();
      lctx.moveTo(lw / 2 - 14, lh / 2); lctx.lineTo(lw / 2 + 14, lh / 2);
      lctx.moveTo(lw / 2, lh / 2 - 14); lctx.lineTo(lw / 2, lh / 2 + 14);
      lctx.stroke();

      if (nx < 0.5) {
        loupeEl.style.left = 'auto';
        loupeEl.style.right = '14px';
      } else {
        loupeEl.style.right = 'auto';
        loupeEl.style.left = '14px';
      }
      loupeEl.style.display = 'block';
    };

    const dragRenderTick = () => {
      if (dragDirty) {
        dragDirty = false;
        drawCropOverlayFast();
        if (activeFocusNorm) drawLoupeFast(activeFocusNorm[0], activeFocusNorm[1]);
      }
      if (dragIdx >= 0) {
        dragRafId = requestAnimationFrame(dragRenderTick);
      } else {
        dragRafId = 0;
      }
    };

    const beginDragAt = (clientX, clientY) => {
      if (cropWrap.style.display === 'none') return false;
      refreshCropRect();
      if (!cachedRect) return false;
      const w = cachedRect.width, h = cachedRect.height;
      const px = clientX - cachedRect.left;
      const py = clientY - cachedRect.top;

      // 스테이지 전체 어디서든(이미지 바깥쪽 여백 포함) 반경 110px 내 가장 가까운 핸들 선택
      let bestDist = 110;
      let chosenType = '';
      let chosenIdx = -1;

      for (let i = 0; i < 4; i++) {
        const hx = corners[i][0] * w, hy = corners[i][1] * h;
        const d = Math.hypot(px - hx, py - hy);
        if (d < bestDist) {
          bestDist = d;
          chosenType = 'corner';
          chosenIdx = i;
        }
      }
      if (chosenIdx < 0) {
        for (let i = 0; i < 4; i++) {
          const pA = corners[i], pB = corners[(i + 1) % 4];
          const mx = (pA[0] + pB[0]) * 0.5 * w;
          const my = (pA[1] + pB[1]) * 0.5 * h;
          const d = Math.hypot(px - mx, py - my);
          if (d < bestDist) {
            bestDist = d;
            chosenType = 'edge';
            chosenIdx = i;
          }
        }
      }
      if (chosenIdx < 0) return false;

      dragMode = chosenType;
      dragIdx = chosenIdx;
      dragStartClient = [clientX, clientY];
      if (dragMode === 'corner') {
        dragOrigCorner = [corners[dragIdx][0], corners[dragIdx][1]];
        activeFocusNorm = [dragOrigCorner[0], dragOrigCorner[1]];
      } else {
        const iA = dragIdx, iB = (dragIdx + 1) % 4;
        dragOrigEdge = [[corners[iA][0], corners[iA][1]], [corners[iB][0], corners[iB][1]]];
        activeFocusNorm = [(corners[iA][0] + corners[iB][0]) * 0.5, (corners[iA][1] + corners[iB][1]) * 0.5];
      }
      setHandleHighlight(dragMode, dragIdx);
      dragDirty = true;
      if (!dragRafId) dragRafId = requestAnimationFrame(dragRenderTick);
      return true;
    };

    const moveDragTo = (clientX, clientY) => {
      if (dragIdx < 0 || !cachedRect || !dragStartClient) return;
      const dx = (clientX - dragStartClient[0]) / cachedRect.width;
      const dy = (clientY - dragStartClient[1]) / cachedRect.height;

      if (dragMode === 'corner' && dragOrigCorner) {
        const nx = Math.min(0.995, Math.max(0.005, dragOrigCorner[0] + dx));
        const ny = Math.min(0.995, Math.max(0.005, dragOrigCorner[1] + dy));
        corners[dragIdx] = [nx, ny];
        activeFocusNorm = [nx, ny];
      } else if (dragMode === 'edge' && dragOrigEdge) {
        const iA = dragIdx, iB = (dragIdx + 1) % 4;
        const moveX = (dragIdx === 1 || dragIdx === 3) ? dx : dx * 0.25;
        const moveY = (dragIdx === 0 || dragIdx === 2) ? dy : dy * 0.25;
        corners[iA] = [
          Math.min(0.995, Math.max(0.005, dragOrigEdge[0][0] + moveX)),
          Math.min(0.995, Math.max(0.005, dragOrigEdge[0][1] + moveY))
        ];
        corners[iB] = [
          Math.min(0.995, Math.max(0.005, dragOrigEdge[1][0] + moveX)),
          Math.min(0.995, Math.max(0.005, dragOrigEdge[1][1] + moveY))
        ];
        activeFocusNorm = [(corners[iA][0] + corners[iB][0]) * 0.5, (corners[iA][1] + corners[iB][1]) * 0.5];
      }
      dragDirty = true;
    };

    const endDrag = () => {
      if (dragIdx < 0) return;
      dragIdx = -1;
      dragMode = '';
      dragStartClient = null;
      dragOrigCorner = null;
      dragOrigEdge = null;
      activeFocusNorm = null;
      setHandleHighlight('', -1);
      if (loupeEl) loupeEl.style.display = 'none';
    };

    // iOS Safari 네이티브 터치 이벤트 (passive: false 로 스크롤/바운스 완전 차단)
    stageEl.addEventListener('touchstart', (e) => {
      if (cropWrap.style.display === 'none' || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (beginDragAt(t.clientX, t.clientY)) e.preventDefault();
    }, { passive: false });

    stageEl.addEventListener('touchmove', (e) => {
      if (dragIdx < 0 || !e.touches || !e.touches.length) return;
      e.preventDefault();
      const t = e.touches[0];
      moveDragTo(t.clientX, t.clientY);
    }, { passive: false });

    stageEl.addEventListener('touchend', endDrag, { passive: true });
    stageEl.addEventListener('touchcancel', endDrag, { passive: true });

    // 데스크톱 마우스 이벤트
    stageEl.addEventListener('mousedown', (e) => {
      if (cropWrap.style.display === 'none') return;
      if (beginDragAt(e.clientX, e.clientY)) e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (dragIdx >= 0) moveDragTo(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', endDrag);

    // 클라이언트 폴백 (orig 무보정 / magic 부드러운 레벨 / bw 흑백)
    const renderClientFallback = () => {
      if (!srcCanvas) return;
      const sw = srcCanvas.width, sh = srcCanvas.height;
      const ord = _orderQuadNorm(corners);
      const srcPts = ord.map((p) => [p[0] * sw, p[1] * sh]);
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      let dw = Math.max(200, Math.round(Math.max(dist(srcPts[0], srcPts[1]), dist(srcPts[3], srcPts[2]))));
      let dh = Math.max(200, Math.round(Math.max(dist(srcPts[1], srcPts[2]), dist(srcPts[0], srcPts[3]))));
      const maxOut = 1800;
      if (Math.max(dw, dh) > maxOut) {
        const sc = maxOut / Math.max(dw, dh);
        dw = Math.max(200, Math.round(dw * sc));
        dh = Math.max(200, Math.round(dh * sc));
      }

      const dstPts = [[0, 0], [dw - 1, 0], [dw - 1, dh - 1], [0, dh - 1]];
      const H = _computeHomography(dstPts, srcPts);
      const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
      const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

      const warpCanvas = document.createElement('canvas');
      warpCanvas.width = dw; warpCanvas.height = dh;
      const wCtx = warpCanvas.getContext('2d');
      const wImg = wCtx.createImageData(dw, dh);
      const dst = wImg.data;

      const h0 = H[0], h1 = H[1], h2 = H[2], h3 = H[3], h4 = H[4], h5 = H[5], h6 = H[6], h7 = H[7];
      for (let y = 0; y < dh; y++) {
        for (let x = 0; x < dw; x++) {
          const w = h6 * x + h7 * y + 1;
          const sx = (h0 * x + h1 * y + h2) / w;
          const sy = (h3 * x + h4 * y + h5) / w;
          const di = (y * dw + x) * 4;
          const x0 = Math.max(0, Math.min(sw - 2, sx | 0));
          const y0 = Math.max(0, Math.min(sh - 2, sy | 0));
          const fx = Math.max(0, Math.min(1, sx - x0));
          const fy = Math.max(0, Math.min(1, sy - y0));
          const i00 = (y0 * sw + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + sw * 4;
          const i11 = i01 + 4;
          const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
          dst[di]     = srcData[i00] * w00     + srcData[i10] * w10     + srcData[i01] * w01     + srcData[i11] * w11;
          dst[di + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
          dst[di + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
          dst[di + 3] = 255;
        }
      }

      if (scanMode !== 'orig') {
        const lums = [];
        for (let i = 0; i < dst.length; i += 40) {
          lums.push(0.299 * dst[i] + 0.587 * dst[i + 1] + 0.114 * dst[i + 2]);
        }
        lums.sort((a, b) => a - b);
        const pLo = lums[Math.floor(lums.length * 0.01)] || 10;
        const pHi = Math.max(pLo + 50, lums[Math.floor(lums.length * 0.94)] || 235);
        const gain = 255.0 / (pHi - pLo);

        if (scanMode === 'bw') {
          for (let i = 0; i < dst.length; i += 4) {
            const lum = 0.299 * dst[i] + 0.587 * dst[i + 1] + 0.114 * dst[i + 2];
            let v = (lum - pLo) * gain;
            if (v > 226) v = 255;
            dst[i] = dst[i + 1] = dst[i + 2] = Math.max(0, Math.min(255, v));
          }
        } else {
          for (let i = 0; i < dst.length; i += 4) {
            dst[i]     = Math.max(0, Math.min(255, (dst[i] - pLo) * gain));
            dst[i + 1] = Math.max(0, Math.min(255, (dst[i + 1] - pLo) * gain));
            dst[i + 2] = Math.max(0, Math.min(255, (dst[i + 2] - pLo) * gain));
          }
        }
      }
      wCtx.putImageData(wImg, 0, 0);

      const swap = (rotDeg % 180) !== 0;
      const fw = swap ? dh : dw, fh = swap ? dw : dh;
      outCanvas.width = fw; outCanvas.height = fh;
      const oCtx = outCanvas.getContext('2d');
      oCtx.save();
      oCtx.translate(fw / 2, fh / 2);
      oCtx.rotate((rotDeg * Math.PI) / 180);
      oCtx.drawImage(warpCanvas, -dw / 2, -dh / 2);
      oCtx.restore();

      resultDataUrl = outCanvas.toDataURL('image/jpeg', 0.92);
      resImg.style.display = 'none';
      outCanvas.style.display = 'block';
    };

    const runProcessScan = async (autoRotateFlag) => {
      busyEl.textContent = autoRotateFlag ? '문서 평탄화 및 방향 확인 중...' : '처리 중...';
      busyEl.style.display = 'flex';
      if (rotBadge && !autoRotateFlag) rotBadge.style.display = 'none';
      ov.querySelectorAll('.hc-ds-mode-btn').forEach((b) => {
        b.style.background = (b.dataset.mode === scanMode) ? '#2563EB' : '#334155';
      });
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 7000) : null;
      try {
        const pin = (typeof window.getAppAuthPin === 'function') ? window.getAppAuthPin() : '';
        const r = await fetch('/api/erp/doc_scanner/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-HC-Auth': pin, 'X-HC-Mobile-App': '1' },
          body: JSON.stringify({
            authKey: pin,
            imageBase64: srcRawDataUrl,
            corners,
            mode: scanMode,
            rotateDeg: rotDeg,
            autoRotate: Boolean(autoRotateFlag)
          }),
          signal: ctrl ? ctrl.signal : undefined
        });
        const j = await r.json();
        if (j && j.ok && j.dataUrl) {
          const autoDeg = Number(j.autoRotatedDeg || 0);
          if (autoRotateFlag && (autoDeg === 90 || autoDeg === 180 || autoDeg === 270)) {
            rotDeg = (rotDeg + autoDeg) % 360;
            if (rotBadge) {
              rotBadge.textContent = `위아래 자동 보정됨 (${autoDeg}°)`;
              rotBadge.style.display = 'block';
            }
          }
          resultDataUrl = j.dataUrl;
          outCanvas.style.display = 'none';
          resImg.src = resultDataUrl;
          resImg.style.display = 'block';
          busyEl.style.display = 'none';
          if (tid) clearTimeout(tid);
          return;
        }
      } catch (_) {}
      if (tid) clearTimeout(tid);
      renderClientFallback();
      busyEl.style.display = 'none';
    };

    const detectBestCornersForSource = async (preCorners) => {
      // 1순위: 서버 DocAligner 딥러닝 모델 (최대 640px 저용량 전송, 2.5초 타임아웃)
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tid = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
      try {
        const detW = Math.min(640, srcCanvas.width);
        const detH = Math.max(120, Math.round(detW * (srcCanvas.height / srcCanvas.width)));
        const detC = document.createElement('canvas');
        detC.width = detW; detC.height = detH;
        detC.getContext('2d').drawImage(srcCanvas, 0, 0, detW, detH);
        const detB64 = detC.toDataURL('image/jpeg', 0.85);
        const pin = (typeof window.getAppAuthPin === 'function') ? window.getAppAuthPin() : '';
        const r = await fetch('/api/erp/doc_scanner/detect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-HC-Auth': pin, 'X-HC-Mobile-App': '1' },
          body: JSON.stringify({ authKey: pin, imageBase64: detB64 }),
          signal: ctrl ? ctrl.signal : undefined
        });
        const j = await r.json();
        if (j && j.ok && j.detected && Array.isArray(j.corners) && j.corners.length === 4) {
          if (tid) clearTimeout(tid);
          return { corners: _orderQuadNorm(j.corners), conf: Number(j.confidence || 0.90), detected: true };
        }
      } catch (_) {}
      if (tid) clearTimeout(tid);

      // 2순위: 온디바이스 경량 폴백
      const probe = document.createElement('canvas');
      const localRes = _detectQuadOnDevice(srcCanvas, srcCanvas.width, srcCanvas.height, probe, 240);
      if (localRes.corners) {
        return { corners: localRes.corners, conf: localRes.confidence, detected: true };
      }
      if (preCorners && Array.isArray(preCorners) && preCorners.length === 4) {
        return { corners: _orderQuadNorm(preCorners), conf: 0.40, detected: true };
      }
      return { corners: [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]], conf: 0, detected: false };
    };

    const showManualCropView = () => {
      busyEl.style.display = 'none';
      cropWrap.style.display = 'inline-block';
      cropBar.style.display = 'flex';
      const initDraw = () => {
        refreshCropRect();
        drawCropOverlayFast();
      };
      if (cropImg.complete && cropImg.naturalWidth) requestAnimationFrame(initDraw);
      else cropImg.onload = () => requestAnimationFrame(initDraw);
    };

    const captureAndPrepareCrop = async (w, hImg, drawFn, preCorners) => {
      stopLiveTrack();
      const maxDim = 2000;
      const scale = Math.min(1, maxDim / Math.max(w, hImg));
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(hImg * scale));
      srcCanvas = document.createElement('canvas');
      srcCanvas.width = tw; srcCanvas.height = th;
      drawFn(srcCanvas.getContext('2d'), tw, th);
      srcRawDataUrl = srcCanvas.toDataURL('image/jpeg', 0.92);

      const lScale = Math.min(1, 900 / Math.max(tw, th));
      loupeSrcCanvas = document.createElement('canvas');
      loupeSrcCanvas.width = Math.max(1, Math.round(tw * lScale));
      loupeSrcCanvas.height = Math.max(1, Math.round(th * lScale));
      loupeSrcCanvas.getContext('2d').drawImage(srcCanvas, 0, 0, loupeSrcCanvas.width, loupeSrcCanvas.height);

      rotDeg = 0;
      scanMode = 'orig'; // 기본 무보정
      cachedRect = null;

      liveWrap.style.display = 'none'; fbBox.style.display = 'none';
      cropWrap.style.display = 'none'; cropBar.style.display = 'none';
      liveBar.style.display = 'none';
      editBar.style.display = 'none';
      cropImg.src = srcRawDataUrl;
      busyEl.style.display = 'flex';

      const det = await detectBestCornersForSource(preCorners);
      corners = det.corners;

      // 촬영/선택 직후: DocAligner가 잡은 4모서리를 크롭 화면에 바로 띄워 확인·조정 가능하게 함
      showManualCropView();
    };

    const startLiveTrack = () => {
      if (liveTimer) clearInterval(liveTimer);
      if (liveRafId) cancelAnimationFrame(liveRafId);
      isLiveActive = true;
      liveStableCnt = 0;
      livePrevCorners = null;
      let missCnt = 0;
      let targetLiveCorners = null;
      let displayLiveCorners = null;
      let inFlight = false;
      livePoly.style.display = 'none';
      if (staticGuide) staticGuide.style.display = 'block';
      statusPill.textContent = '문서를 프레임 안에 맞춰주세요';
      statusPill.style.background = 'rgba(15,23,42,0.82)';

      const srvCanvas = document.createElement('canvas');

      // 60fps 부드러운 라이브 폴리곤 보간 루프
      const liveRenderLoop = () => {
        if (!isLiveActive || liveWrap.style.display === 'none') {
          liveRafId = 0;
          return;
        }
        if (targetLiveCorners) {
          if (!displayLiveCorners) {
            displayLiveCorners = targetLiveCorners.map((p) => [p[0], p[1]]);
          } else {
            const alpha = 0.28;
            displayLiveCorners = displayLiveCorners.map((p, i) => [
              p[0] + (targetLiveCorners[i][0] - p[0]) * alpha,
              p[1] + (targetLiveCorners[i][1] - p[1]) * alpha
            ]);
          }
          drawLiveQuad(displayLiveCorners);
        }
        liveRafId = requestAnimationFrame(liveRenderLoop);
      };
      liveRafId = requestAnimationFrame(liveRenderLoop);

      // 320ms 간격 DocAligner fast=true 추론 (288px 초저용량 JPEG)
      liveTimer = setInterval(async () => {
        if (!isLiveActive || inFlight || !video.videoWidth || !video.videoHeight || liveWrap.style.display === 'none') return;
        inFlight = true;
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const tid = ctrl ? setTimeout(() => ctrl.abort(), 1200) : null;
        try {
          const vw = video.videoWidth, vh = video.videoHeight;
          const sw = 288, sh = Math.max(160, Math.round(sw * (vh / vw)));
          srvCanvas.width = sw; srvCanvas.height = sh;
          srvCanvas.getContext('2d').drawImage(video, 0, 0, sw, sh);
          const b64 = srvCanvas.toDataURL('image/jpeg', 0.60);
          const pin = (typeof window.getAppAuthPin === 'function') ? window.getAppAuthPin() : '';
          const r = await fetch('/api/erp/doc_scanner/detect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-HC-Auth': pin, 'X-HC-Mobile-App': '1' },
            body: JSON.stringify({ authKey: pin, imageBase64: b64, fast: true }),
            signal: ctrl ? ctrl.signal : undefined
          });
          const j = await r.json();
          if (!isLiveActive || liveWrap.style.display === 'none') {
            if (tid) clearTimeout(tid);
            inFlight = false;
            return;
          }
          if (j && j.ok && j.detected && Array.isArray(j.corners) && j.corners.length === 4) {
            missCnt = 0;
            const ord = _orderQuadNorm(j.corners);
            targetLiveCorners = ord;
            if (staticGuide) staticGuide.style.display = 'none';
            if (autoSnapOn && livePrevCorners) {
              let maxMove = 0;
              for (let i = 0; i < 4; i++) {
                maxMove = Math.max(
                  maxMove,
                  Math.abs(ord[i][0] - livePrevCorners[i][0]),
                  Math.abs(ord[i][1] - livePrevCorners[i][1])
                );
              }
              liveStableCnt = (maxMove < 0.025) ? (liveStableCnt + 1) : 0;
              if (liveStableCnt >= 3) {
                if (tid) clearTimeout(tid);
                inFlight = false;
                captureAndPrepareCrop(
                  video.videoWidth,
                  video.videoHeight,
                  (c, tw, th) => c.drawImage(video, 0, 0, tw, th),
                  ord
                );
                return;
              }
              statusPill.textContent = '문서 인식됨 · 움직이지 마세요';
              statusPill.style.background = 'rgba(21,128,61,0.92)';
            } else {
              statusPill.textContent = '문서 테두리 인식됨 · 촬영하기를 누르세요';
              statusPill.style.background = 'rgba(21,128,61,0.92)';
            }
            livePrevCorners = ord.map((p) => [p[0], p[1]]);
          } else {
            missCnt += 1;
            if (missCnt >= 3) {
              targetLiveCorners = null;
              displayLiveCorners = null;
              livePoly.style.display = 'none';
              if (staticGuide) staticGuide.style.display = 'block';
              livePrevCorners = null;
              liveStableCnt = 0;
              statusPill.textContent = '문서를 프레임 안에 맞춰주세요';
              statusPill.style.background = 'rgba(15,23,42,0.82)';
            }
          }
        } catch (_) {
          // 네트워크 일시 지연 시 기존 상태 유지
        }
        if (tid) clearTimeout(tid);
        inFlight = false;
      }, 320);
    };

    const handlePickedFile = (ev) => {
      const f = ev && ev.target && ev.target.files && ev.target.files[0];
      if (!f) return;
      // 아이폰 기본 문서 스캔 등으로 만든 PDF는 이미지 크롭 없이 즉시 업로드 콜백으로 전달
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')) {
        const frPdf = new FileReader();
        frPdf.onload = () => {
          const dUrl = String(frPdf.result || '');
          closeAll();
          if (typeof opts.onCapture === 'function') opts.onCapture(f, dUrl);
        };
        frPdf.readAsDataURL(f);
        return;
      }
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image();
        im.onload = () => captureAndPrepareCrop(
          im.naturalWidth || im.width,
          im.naturalHeight || im.height,
          (c, tw, th) => c.drawImage(im, 0, 0, tw, th),
          null
        );
        im.src = String(fr.result || '');
      };
      fr.readAsDataURL(f);
    };
    document.getElementById('hc-ds-file-pick').onchange = handlePickedFile;
    document.getElementById('hc-ds-native-cam').onchange = handlePickedFile;
    document.getElementById('hc-ds-file-fb').onchange = handlePickedFile;
    document.getElementById('hc-ds-file-fb-album').onchange = handlePickedFile;

    document.getElementById('hc-ds-snap').onclick = () => {
      if (!video.videoWidth || !video.videoHeight) return;
      captureAndPrepareCrop(
        video.videoWidth,
        video.videoHeight,
        (c, tw, th) => c.drawImage(video, 0, 0, tw, th),
        livePrevCorners
      );
    };

    document.getElementById('hc-ds-crop-auto').onclick = async () => {
      if (!srcCanvas) return;
      busyEl.style.display = 'flex';
      const det = await detectBestCornersForSource(null);
      corners = det.corners;
      busyEl.style.display = 'none';
      drawCropOverlayFast();
    };

    document.getElementById('hc-ds-crop-full').onclick = () => {
      corners = [[0.01, 0.01], [0.99, 0.01], [0.99, 0.99], [0.01, 0.99]];
      drawCropOverlayFast();
    };

    document.getElementById('hc-ds-crop-skip').onclick = async () => {
      if (!srcRawDataUrl) return;
      if (isMultiPage) {
        resultDataUrl = srcRawDataUrl;
        cropWrap.style.display = 'none';
        cropBar.style.display = 'none';
        outCanvas.style.display = 'none';
        resImg.src = resultDataUrl;
        resImg.style.display = 'block';
        editBar.style.display = 'flex';
        renderMultiPageUi();
        return;
      }
      const blob = await (await fetch(srcRawDataUrl)).blob();
      const fname = 'doc_orig_' + Date.now() + '.jpg';
      const fObj = new File([blob], fname, { type: 'image/jpeg' });
      const dUrl = srcRawDataUrl;
      closeAll();
      if (typeof opts.onCapture === 'function') opts.onCapture(fObj, dUrl);
    };

    document.getElementById('hc-ds-crop-go').onclick = async () => {
      cropWrap.style.display = 'none';
      cropBar.style.display = 'none';
      editBar.style.display = 'flex';
      await runProcessScan(true);
      renderMultiPageUi();
    };

    const backToCamera = () => {
      cropWrap.style.display = 'none'; cropBar.style.display = 'none';
      resImg.style.display = 'none'; outCanvas.style.display = 'none'; editBar.style.display = 'none';
      resultDataUrl = '';
      if (rotBadge) rotBadge.style.display = 'none';
      if (loupeEl) loupeEl.style.display = 'none';
      renderMultiPageUi();
      if (stream) {
        liveWrap.style.display = 'flex'; liveBar.style.display = 'flex';
        startLiveTrack();
      } else {
        fbBox.style.display = 'flex';
      }
    };
    document.getElementById('hc-ds-crop-retake').onclick = backToCamera;
    document.getElementById('hc-ds-retake').onclick = backToCamera;

    document.getElementById('hc-ds-back-crop').onclick = () => {
      resImg.style.display = 'none'; outCanvas.style.display = 'none'; editBar.style.display = 'none';
      if (rotBadge) rotBadge.style.display = 'none';
      showManualCropView();
    };

    ov.querySelectorAll('.hc-ds-mode-btn').forEach((b) => {
      b.onclick = () => { scanMode = b.dataset.mode || 'orig'; runProcessScan(false); };
    });
    document.getElementById('hc-ds-rot').onclick = () => { rotDeg = (rotDeg + 90) % 360; runProcessScan(false); };

    if (addNextBtn) {
      addNextBtn.onclick = async () => {
        if (!resultDataUrl) return;
        const fObj = await dataUrlToScanFile(resultDataUrl, capturedPages.length + 1);
        capturedPages.push({ file: fObj, dataUrl: resultDataUrl });
        rotDeg = 0;
        scanMode = 'orig';
        backToCamera();
      };
    }

    if (liveSubmitAllBtn) {
      liveSubmitAllBtn.onclick = async () => {
        await submitAllPagesAndClose();
      };
    }

    document.getElementById('hc-ds-use').onclick = async () => {
      if (!resultDataUrl) return;
      if (isMultiPage) {
        const fObj = await dataUrlToScanFile(resultDataUrl, capturedPages.length + 1);
        capturedPages.push({ file: fObj, dataUrl: resultDataUrl });
        await submitAllPagesAndClose();
        return;
      }
      const blob = await (await fetch(resultDataUrl)).blob();
      const fname = 'doc_scan_' + Date.now() + '.jpg';
      const fObj = new File([blob], fname, { type: 'image/jpeg' });
      const dUrl = resultDataUrl;
      closeAll();
      if (typeof opts.onCapture === 'function') opts.onCapture(fObj, dUrl);
    };

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560, min: 1280 }, height: { ideal: 1920, min: 720 } },
        audio: false
      }).then(async (s) => {
        stream = s;
        video.srcObject = s;
        const tr = s.getVideoTracks && s.getVideoTracks()[0];
        if (tr) {
          try {
            const caps = tr.getCapabilities ? tr.getCapabilities() : {};
            if (caps && caps.torch) torchBtn.style.display = 'inline-block';
            if (tr.applyConstraints) {
              const adv = [];
              if (caps && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) adv.push({ focusMode: 'continuous' });
              if (caps && Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) adv.push({ exposureMode: 'continuous' });
              if (adv.length) await tr.applyConstraints({ advanced: adv });
            }
          } catch (_) {}
        }
        video.onloadedmetadata = () => startLiveTrack();
      }).catch(() => {
        liveWrap.style.display = 'none'; liveBar.style.display = 'none';
        fbBox.style.display = 'flex';
      });
    } else {
      liveWrap.style.display = 'none'; liveBar.style.display = 'none';
      fbBox.style.display = 'flex';
    }
  };
})();
