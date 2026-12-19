// L1 장기요양 통합관리 — 정식 표준약관 계약서(제1조~제18조) · 급여제공계획서(평가15) · 필수 동의서 3종 공용 모듈
(function () {
  if (window._hcOfficialDocsLoaded) return;
  window._hcOfficialDocsLoaded = true;

  var FALLBACK_LIMITS = {
    '2024': { '1등급': 2069900, '2등급': 1869600, '3등급': 1455800, '4등급': 1341800, '5등급': 1151600, '인지지원등급': 643900 },
    '2025': { '1등급': 2306400, '2등급': 2083400, '3등급': 1485700, '4등급': 1370600, '5등급': 1177000, '인지지원등급': 657400 },
    '2026': { '1등급': 2512900, '2등급': 2083400, '3등급': 1485700, '4등급': 1370600, '5등급': 1177000, '인지지원등급': 657400 }
  };

  function _esc(v) {
    if (typeof h === 'function') return h(v);
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _won(v) {
    if (typeof won === 'function') return won(v);
    return Math.round(Number(v || 0)).toLocaleString('ko-KR') + '원';
  }
  function _today() {
    if (typeof todayStr === 'function') return todayStr();
    return new Date().toISOString().slice(0, 10);
  }
  function _agMeta() {
    var m = (typeof getAgencyMeta === 'function') ? getAgencyMeta() : ((typeof agencyInfo === 'function') ? agencyInfo() : {});
    var name = (m && m.name) || (typeof getAgencyName === 'function' ? getAgencyName() : '') || '장기요양기관';
    var code = (m && m.code) || (typeof APP !== 'undefined' && APP && APP.agency) || '';
    var ceo = (m && (m.ceo || m.director)) || '';
    var phone = (m && (m.phone || m.tel)) || '';
    var addr = (m && (m.addr || m.address)) || '';
    return { name: name, code: code, ceo: ceo, phone: phone, addr: addr };
  }
  function _signImg(svg, nm, opts) {
    if (typeof renderInlineSignImg === 'function') return renderInlineSignImg(svg, nm, opts);
    if (svg) return '<img src="' + svg + '" alt="' + _esc(nm || '서명') + '" style="max-height:38px;max-width:100%;object-fit:contain;">';
    return '<span style="font-size:10px;color:#94A3B8;">(미서명)</span>';
  }
  function _parseCopayRate(raw) {
    var m = String(raw || '15%').match(/(\d+(?:\.\d+)?)/);
    var n = m ? Number(m[1]) : 15;
    if (isNaN(n) || n < 0) n = 15;
    return n;
  }
  function _monthlyLimit(grade, yr) {
    var g = String(grade || '4등급').trim();
    var y = String(yr || _today().slice(0, 4)).slice(0, 4);
    try {
      if (typeof SW_CALC_TARIFFS_BY_YEAR !== 'undefined' && SW_CALC_TARIFFS_BY_YEAR) {
        var tbl = SW_CALC_TARIFFS_BY_YEAR[y] || SW_CALC_TARIFFS_BY_YEAR['2026'] || SW_CALC_TARIFFS_BY_YEAR['2025'];
        if (tbl && tbl.limits && tbl.limits[g]) return Number(tbl.limits[g]);
      }
    } catch (e) {}
    var fb = FALLBACK_LIMITS[y] || FALLBACK_LIMITS['2026'];
    return Number(fb[g] || fb['4등급'] || 1370600);
  }
  function _findPatientObj(c) {
    try {
      var nm = (c && c['수급자성명']) || '';
      var cert = (c && (c['장기요양인정번호'] || c.certNo)) || '';
      var pool = (typeof APP !== 'undefined' && APP && APP.data)
        ? (APP.data.allPatientsMerged || APP.data.patients || [])
        : [];
      return pool.find(function (p) {
        if (!p) return false;
        if (cert && String(p.certNo || '').trim() === String(cert).trim()) return true;
        if (nm && String(p.name || '').trim() === String(nm).trim()) return true;
        return false;
      }) || null;
    } catch (e) {
      return null;
    }
  }

  function _hcCalcClientPlanSummary(c) {
    c = c || {};
    var refDt = (typeof _clientContractRefDate === 'function') ? _clientContractRefDate(c) : (c['서비스 개시일'] || _today());
    var yr = String(refDt || _today()).slice(0, 4);
    var slots = [];
    try {
      if (typeof ensureClientServicePlanSlots === 'function') slots = ensureClientServicePlanSlots(c) || [];
    } catch (e) {}
    var planCat = {};
    try {
      if (typeof getServicePlanCatalogForDate === 'function') planCat = getServicePlanCatalogForDate(refDt) || {};
    } catch (e) {}
    if (!slots.length) {
      slots = [{ svcType: '방문요양', code: 'CARE_180', mins: 180, start: '09:00', end: '12:00', days: ['월', '화', '수', '목', '금'], preset: 'WEEK5' }];
    }
    var items = [];
    var totalGross = 0;
    var svcTypes = new Set();
    for (var i = 0; i < slots.length; i++) {
      var s = slots[i] || {};
      var st = s.svcType || '방문요양';
      svcTypes.add(st);
      var catArr = planCat[st] || planCat['방문요양'] || [];
      var found = null;
      for (var j = 0; j < catArr.length; j++) {
        if (catArr[j] && (catArr[j].code === s.code || Number(catArr[j].mins) === Number(s.mins))) {
          found = catArr[j];
          break;
        }
      }
      var fee = found && found.fee ? Number(found.fee) : (st === '방문목욕' ? 77970 : st === '방문간호' ? 52310 : st === '가족요양' ? 24580 : 55350);
      var days = Array.isArray(s.days) && s.days.length ? s.days : ['월', '화', '수', '목', '금'];
      var estVisits = Math.min(31, Math.max(1, Math.round(days.length * 4.3)));
      if (st === '방문목욕' && days.length > 2) estVisits = 4;
      var lineTotal = fee * estVisits;
      totalGross += lineTotal;
      items.push({
        idx: i + 1,
        svcType: st,
        label: (found && found.label) || (st + ' ' + (s.mins || 180) + '분'),
        mins: s.mins || (found && found.mins) || 180,
        start: s.start || '09:00',
        end: s.end || '12:00',
        days: days,
        fee: fee,
        estVisits: estVisits,
        lineTotal: lineTotal
      });
    }
    var grade = c['등급'] || '4등급';
    var limitAmt = _monthlyLimit(grade, yr);
    var ratePct = _parseCopayRate(c['본인부담율'] || '15%');
    var withinLimit = Math.min(totalGross, limitAmt);
    var excessAmt = Math.max(0, totalGross - limitAmt);
    var rawCopay = Math.floor((withinLimit * (ratePct / 100)) / 10) * 10;
    var nhisPay = Math.max(0, withinLimit - rawCopay);
    var totalCopay = rawCopay + excessAmt;

    var pObj = _findPatientObj(c);
    var needsText = '';
    if (pObj && pObj.needs10 && pObj.needs10.summary) {
      needsText = String(pObj.needs10.summary).trim();
    } else if (pObj && pObj.needsSummary) {
      needsText = String(pObj.needsSummary).trim();
    } else {
      needsText = '신체기능 유지·회복, 인지기능 자극, 안전한 일상생활 지원 및 정서적 안정 도모';
    }
    return {
      yr: yr,
      grade: grade,
      limitAmt: limitAmt,
      ratePct: ratePct,
      items: items,
      svcTypes: Array.from(svcTypes),
      totalGross: totalGross,
      withinLimit: withinLimit,
      excessAmt: excessAmt,
      nhisPay: nhisPay,
      rawCopay: rawCopay,
      totalCopay: totalCopay,
      needsText: needsText,
      pObj: pObj
    };
  }
  window._hcCalcClientPlanSummary = _hcCalcClientPlanSummary;

  function _partyInfo(c, docKind) {
    var ag = _agMeta();
    var nm = c['수급자성명'] || '수급자';
    var gNm = c['보호자 성명'] || nm;
    var cert = c['장기요양인정번호'] || c.certNo || '-';
    var swNm = c['담당자'] || ((typeof APP !== 'undefined' && APP && APP.userName) || '') || '담당 사회복지사';
    var stDt = c['서비스 개시일'] || _today();
    var edDt = c['계약종료일'] || (String(stDt || _today()).slice(0, 4) + '-12-31');
    var pSvg = docKind === 'CAREPLAN' ? (c.carePlanPatientSignSvg || c.patientSignSvg) : c.patientSignSvg;
    var gSvg = docKind === 'CAREPLAN' ? (c.carePlanGuardianSignSvg || c.guardianSignSvg || c.carePlanPatientSignSvg || c.patientSignSvg) : (c.guardianSignSvg || c.patientSignSvg);
    var swSvg = docKind === 'CAREPLAN' ? (c.carePlanSwSignSvg || c.swSignSvg) : c.swSignSvg;
    var pSign = _signImg(pSvg, nm, { fallbackNames: [cert, gNm] });
    var gSign = _signImg(gSvg, gNm, { fallbackNames: [nm, cert, gNm] });
    var swSign = _signImg(swSvg, swNm);
    var dirSign = _signImg(c.directorSignSvg, ag.ceo || '대표자', { fallbackNames: [ag.ceo, '대표자', '시설장', '기관직인'] });
    return { ag: ag, nm: nm, gNm: gNm, cert: cert, swNm: swNm, stDt: stDt, edDt: edDt, pSign: pSign, gSign: gSign, swSign: swSign, dirSign: dirSign };
  }

  function _a4PageWrap(innerHtml) {
    return '<div class="off-standalone-doc hc-a4-sheet" style="width:794px;min-height:1123px;padding:34px 36px;box-sizing:border-box;background:#FFF;color:#0F172A;margin:0 auto;">' +
      '<div style="border:1.8px solid #0F172A;padding:14px 16px;min-height:1055px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;">' +
      innerHtml +
      '</div></div>';
  }
  function _addMonthsIso(isoStr, months) {
    try {
      var parts = String(isoStr || _today()).slice(0, 10).split('-');
      var d = new Date(Number(parts[0]), Number(parts[1]) - 1 + Number(months || 6), Number(parts[2] || 1));
      return d.toISOString().slice(0, 10);
    } catch (e) {
      return '';
    }
  }
  function _fmtKoDate(isoStr) {
    var s = String(isoStr || _today()).slice(0, 10);
    var p = s.split('-');
    if (p.length === 3) return p[0] + '년 ' + p[1] + '월 ' + p[2] + '일';
    return s;
  }

  function _fourSignerTableHtml(pt) {
    return '<table style="width:100%;table-layout:fixed;border-collapse:collapse;font-size:10px;margin-top:6px;">' +
      '<colgroup><col style="width:25%;"><col style="width:25%;"><col style="width:25%;"><col style="width:25%;"></colgroup>' +
      '<tr>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">수급자(이용자)</th>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">보호자(대리인)</th>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">담당 사회복지사</th>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">제공기관장(대표)</th>' +
      '</tr>' +
      '<tr>' +
      '<td style="height:46px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.pSign + '<div style="font-size:9px;color:#334155;">' + _esc(pt.nm) + '</div></td>' +
      '<td style="height:46px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.gSign + '<div style="font-size:9px;color:#334155;">' + _esc(pt.gNm) + '</div></td>' +
      '<td style="height:46px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.swSign + '<div style="font-size:9px;color:#334155;">' + _esc(pt.swNm) + '</div></td>' +
      '<td style="height:46px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.dirSign + '<div style="font-size:9px;color:#334155;">' + _esc(pt.ag.ceo || pt.ag.name) + '</div></td>' +
      '</tr></table>';
  }

  // 1. 재가장기요양급여 이용 표준약관 계약서 (제1조~제18조 정식 전문)
  window.buildClientStandardContractDocHtml = function (c) {
    c = c || {};
    var pt = _partyInfo(c);
    var sm = _hcCalcClientPlanSummary(c);
    var cpRate = c['본인부담율'] || (sm.ratePct + '%');
    var payWay = c['본인부담금 납부 방법'] || '자동이체';
    var svcRows = sm.items.map(function (it) {
      return '<tr>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">' + _esc(it.svcType) + '</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;">' + _esc(it.label) + ' (' + _esc(it.start) + '~' + _esc(it.end) + ')</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:center;">매주 ' + _esc(it.days.join('·')) + ' (월 약 ' + it.estVisits + '회)</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:right;">' + _won(it.fee) + '</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:right;font-weight:800;">' + _won(it.lineTotal) + '</td>' +
        '</tr>';
    }).join('');

    return _a4PageWrap(
      '<div>' +
      '<div style="text-align:center;border-bottom:2px double #0F172A;padding-bottom:7px;margin-bottom:8px;">' +
      '<div style="font-size:10px;color:#475569;">공정거래위원회·보건복지부 재가장기요양급여 표준약관 준거 (' + _esc(pt.ag.name) + ' · 기관기호 ' + _esc(pt.ag.code) + ')</div>' +
      '<h2 style="font-size:15.5px;font-weight:900;margin:3px 0 0;color:#0F172A;">재가장기요양급여 이용 표준약관 계약서</h2>' +
      '</div>' +

      '<div style="font-size:11px;font-weight:900;margin-bottom:3px;">1. 계약 당사자 및 장기요양 인정정보</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:8px;font-size:10px;">' +
      '<colgroup><col style="width:17%;"><col style="width:33%;"><col style="width:17%;"><col style="width:33%;"></colgroup>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">수급자(이용자)</th><td style="border:1px solid #0F172A;padding:4px;"><b>' + _esc(pt.nm) + '</b> (' + _esc(c['수급자생년월일'] || '-') + ')</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">인정번호·등급</th><td style="border:1px solid #0F172A;padding:4px;"><b>' + _esc(pt.cert) + '</b><br>(' + _esc(sm.grade) + ' · 월한도 ' + _won(sm.limitAmt) + ')</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">인정유효기간</th><td style="border:1px solid #0F172A;padding:4px;">' + _esc(c['인정유효기간 시작'] || '-') + ' ~ ' + _esc(c['인정유효기간 종료'] || '-') + '</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">수급자 연락처</th><td style="border:1px solid #0F172A;padding:4px;">' + _esc(c['수급자 연락처'] || '-') + '</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">수급자 주소</th><td colspan="3" style="border:1px solid #0F172A;padding:4px;">' + _esc(c['수급자 주소'] || '-') + '</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">보호자(대리인)</th><td style="border:1px solid #0F172A;padding:4px;"><b>' + _esc(pt.gNm) + '</b> (' + _esc(c['수급자와의 관계'] || '가족') + ')</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">보호자 연락처</th><td style="border:1px solid #0F172A;padding:4px;">' + _esc(c['보호자 연락처'] || '-') + '</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">보호자 주소</th><td colspan="3" style="border:1px solid #0F172A;padding:4px;">' + _esc(c['보호자 주소'] || c['수급자 주소'] || '-') + '</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">제공기관(장)</th><td style="border:1px solid #0F172A;padding:4px;"><b>' + _esc(pt.ag.name) + '</b><br>(기호: ' + _esc(pt.ag.code) + (pt.ag.ceo ? ' · 대표 ' + _esc(pt.ag.ceo) : '') + ')</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">담당 복지사</th><td style="border:1px solid #0F172A;padding:4px;">사회복지사 <b>' + _esc(pt.swNm) + '</b>' + (pt.ag.phone ? '<br>(' + _esc(pt.ag.phone) + ')' : '') + '</td></tr>' +
      '</table>' +

      '<div style="font-size:11px;font-weight:900;margin-bottom:3px;">2. 계약기간 · 이용 급여비용 및 본인부담금 내역</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:6px;font-size:9.8px;">' +
      '<colgroup><col style="width:14%;"><col style="width:30%;"><col style="width:24%;"><col style="width:15%;"><col style="width:17%;"></colgroup>' +
      '<thead><tr style="background:#EFF6FF;"><th style="border:1px solid #0F172A;padding:4px;">급여종류</th><th style="border:1px solid #0F172A;padding:4px;">세부내용 및 시간</th><th style="border:1px solid #0F172A;padding:4px;">이용요일(월 예상)</th><th style="border:1px solid #0F172A;padding:4px;">1회 고시수가</th><th style="border:1px solid #0F172A;padding:4px;">월 예상액</th></tr></thead>' +
      '<tbody>' + svcRows +
      '<tr style="background:#F8FAFC;"><td colspan="2" style="border:1px solid #0F172A;padding:4px;"><b>계약기간:</b> ' + _esc(pt.stDt) + ' ~ ' + _esc(pt.edDt) + '</td><td colspan="3" style="border:1px solid #0F172A;padding:4px;text-align:right;">월 총액 <b>' + _won(sm.totalGross) + '</b> (공단 ' + _won(sm.nhisPay) + ' / <b>본인부담(' + _esc(cpRate) + ') ' + _won(sm.totalCopay) + '</b> · ' + _esc(payWay) + ')</td></tr>' +
      '</tbody></table>' +

      '<div style="font-size:11px;font-weight:900;margin-bottom:3px;">3. 재가장기요양급여 이용 표준약관 전문 (제1조 ~ 제18조)</div>' +
      '<div style="font-size:9.4px;line-height:1.5;color:#1E293B;border:1px solid #CBD5E1;background:#F8FAFC;padding:7px 9px;margin-bottom:8px;">' +
      '<b>제1조(목적)</b> 본 약관은 「노인장기요양보험법」에 의하여 제공기관(<b>' + _esc(pt.ag.name) + '</b>)과 이용자(<b>' + _esc(pt.nm) + '</b>)·보호자(<b>' + _esc(pt.gNm) + '</b>) 간에 재가장기요양급여 이용에 관한 권리·의무 및 제반 사항을 정함을 목적으로 한다.<br>' +
      '<b>제2조(계약당사자 및 대리인)</b> 계약은 제공기관과 수급자 간에 체결하며, 수급자의 심신 상태 등으로 직접 의사표시가 어려운 경우 법정대리인 또는 보호자(<b>' + _esc(pt.gNm) + '</b>)가 대리 체결할 수 있다.<br>' +
      '<b>제3조(계약기간)</b> 계약기간은 <b>' + _esc(pt.stDt) + '부터 ' + _esc(pt.edDt) + '까지</b>로 하며, 기간 만료 1개월 전까지 당사자 어느 일방의 서면 해지 통지가 없으면 동일 조건으로 연장(또는 장기요양인정 유효기간 만료일까지)되는 것으로 본다.<br>' +
      '<b>제4조(급여의 종류 및 내용)</b> 제공기관이 제공하는 재가급여는 위 표 및 별첨 「장기요양급여 제공계획서」에 따르며, 신체활동 지원, 인지활동·정서지원, 일상생활 함께하기, 방문목욕·방문간호 등 수급자의 욕구와 기능상태에 맞게 제공한다.<br>' +
      '<b>제5조(급여제공계획 수립 및 변경)</b> 제공기관은 수급자의 욕구사정 결과를 바탕으로 「장기요양급여 제공계획서」를 수립·설명하고 동의를 받아야 하며, 수급자의 상태 변화·등급 변경·보호자 요청 시 계획을 변경·통지한다.<br>' +
      '<b>제6조(신원확인 및 급여제공기록 교부)</b> 요양보호사 등은 방문 시 신분을 밝히고 스마트장기요양(RFID) 태그 전송 또는 「장기요양급여 제공기록지」(별지 제12호서식)를 작성·교부하여 이용자가 열람할 수 있도록 한다.<br>' +
      '<b>제7조(급여비용 및 월 한도액)</b> 장기요양급여비용은 보건복지부장관이 고시한 「장기요양급여 제공기준 및 급여비용 산정방법」에 따르며, 등급별 월 한도액(<b>' + _won(sm.limitAmt) + '</b>)을 초과하는 비용은 전액 이용자 본인이 부담한다.<br>' +
      '<b>제8조(본인부담금 산정·납부)</b> 이용자는 급여비용 중 법정 본인부담률(<b>' + _esc(cpRate) + '</b>, 10원 미만 절사)에 해당하는 금액을 매월 말일 정산 후 익월 지정일(<b>' + _esc(payWay) + '</b>)까지 납부한다. 제공기관은 법 제35조의2에 따라 본인부담금을 임의로 면제·할인하지 않는다.<br>' +
      '<b>제9조(비급여 대상 및 비용)</b> 법령상 비급여 항목을 제공하는 경우 제공기관은 사전에 항목과 단가를 명시하여 이용자·보호자의 서면 동의를 받아야 한다.<br>' +
      '<b>제10조(제공기관의 의무)</b> 제공기관은 성실한 급여 제공, 청결·안전·감염예방 관리, 종사자 교육, 급여비용 명세서 및 영수증 발급, 장기요양 관련 법령 및 평가기준 준수 의무를 진다.<br>' +
      '<b>제11조(이용자 및 보호자의 의무)</b> 이용자·보호자는 수급자의 건강·병력·감염성 질환 등 필요 정보를 제공기관에 알리고, 종사자에 대한 인격적 존중과 안전한 근무환경 조성에 협조하며, 일정 변경 시 사전 통지하여야 한다.<br>' +
      '<b>제12조(응급상황 대처 및 배상책임)</b> 서비스 제공 중 응급상황 발생 시 제공기관은 즉시 보호자 연락 및 119 이송 등 응급조치를 취하며, 기관 또는 종사자의 고의·과실로 수급자에게 손해를 입힌 경우 전문배상책임보험 등을 통해 배상한다.<br>' +
      '<b>제13조(계약의 변경 및 해지)</b> 이용자는 언제든지 서면·유선으로 계약 해지를 요청할 수 있으며, 제공기관은 ① 장기요양등급 상실·시설입소·사망, ② 2개월 이상 본인부담금 미납(최고 후), ③ 종사자에 대한 폭언·폭행·성희롱 등 중대한 사유가 있는 경우 계약을 해지할 수 있다.<br>' +
      '<b>제14조(개인정보 및 비밀유지)</b> 제공기관과 종사자는 직무상 알게 된 수급자·가족의 개인정보 및 민감건강정보를 관련 법령에 따른 청구·관리 목적 외에 제3자에게 누설·제공하지 않는다.<br>' +
      '<b>제15조(노인인권 보호 및 학대예방)</b> 제공기관은 노인인권보호지침을 준수하고, 신체적·정서적·성적·경제적 학대 및 방임을 엄격히 금지하며, 의심 사례 발견 시 노인보호전문기관(1577-1389)에 즉시 신고한다.<br>' +
      '<b>제16조(고충처리 및 이의제기)</b> 이용자·보호자는 급여 내용에 불만이나 건의사항이 있을 경우 제공기관 고충처리 담당자(<b>' + _esc(pt.swNm) + '</b>) 또는 국민건강보험공단에 이의를 제기할 수 있다.<br>' +
      '<b>제17조(분쟁해결 및 관할)</b> 본 계약에 정하지 아니한 사항은 노인장기요양보험법·민법 및 관계 법령에 따르며, 분쟁 발생 시 상호 협의로 해결하되 합의되지 않을 경우 제공기관 소재지 관할 법원의 판결에 따른다.<br>' +
      '<b>제18조(계약서의 작성·보관 및 교부)</b> 본 계약서와 별첨 「장기요양급여 제공계획서」, 「필수 동의서 3종」은 각 2부를 작성(또는 전자문서 교부)하여 제공기관과 이용자·보호자가 각 1부씩 보관한다.' +
      '</div>' +
      '</div>' +
      '<div>' +
      '<div style="text-align:center;font-size:10px;font-weight:800;margin:4px 0;">위 표준약관 계약 내용 및 필수 첨부 서류를 충분히 설명 듣고 이해하였으며, 각 1부씩 교부·보관합니다. &nbsp;(계약일자: <b>' + _esc(pt.stDt) + '</b>)</div>' +
      _fourSignerTableHtml(pt) +
      '</div>'
    );
  };

  // 2. 장기요양급여 제공계획서 (국민건강보험공단 표준서식 · 기관평가 15 기준)
  window.buildClientCarePlanDocHtml = function (c) {
    c = c || {};
    var pt = _partyInfo(c, 'CAREPLAN');
    var sm = _hcCalcClientPlanSummary(c);
    var cpRate = c['본인부담율'] || (sm.ratePct + '%');
    var copayKind = sm.ratePct === 0 ? '기초(0%)' : (sm.ratePct <= 6 ? '의료·감경(6%)' : (sm.ratePct <= 9 ? '감경(9%)' : '일반(15%)'));
    var divStr = String(c['구분'] || '신규');
    var isFirst = divStr === '신규';
    var isChange = divStr.indexOf('변경') >= 0;
    var isRegular = !isFirst && !isChange;
    var nextEvalDt = _addMonthsIso(pt.stDt, 6);
    var signedDateDisp = _fmtKoDate(c.carePlanSignedAt || pt.stDt);

    var hasCare = sm.svcTypes.some(function (t) { return t === '방문요양' || t === '가족요양' || t === '인지활동'; });
    var hasFam = sm.svcTypes.indexOf('가족요양') >= 0;
    var hasCog = sm.svcTypes.indexOf('인지활동') >= 0;
    var hasBath = sm.svcTypes.indexOf('방문목욕') >= 0;
    var hasNurse = sm.svcTypes.indexOf('방문간호') >= 0;

    var chk = function (on) { return on ? '[✓]' : '[ ]'; };
    var weekMap = { '월': [], '화': [], '수': [], '목': [], '금': [], '토': [], '일': [] };
    sm.items.forEach(function (it) {
      it.days.forEach(function (d) {
        if (weekMap[d]) weekMap[d].push('<b>' + _esc(it.svcType) + '</b><br>' + _esc(it.start) + '~' + _esc(it.end));
      });
    });

    var domainRows = '';
    if (hasCare) {
      domainRows +=
        '<tr><td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">방문요양</td><td style="border:1px solid #0F172A;padding:4px;font-weight:700;">신체활동 지원</td><td style="border:1px solid #0F172A;padding:4px;">세면·구강청결, 몸단장, 옷 갈아입기, 화장실 이용, 체위변경·이동보조, 식사 도움 및 낙상·욕창 예방 관찰</td><td style="border:1px solid #0F172A;padding:4px;text-align:center;">계획시간 내<br>(매 방문 시)</td></tr>' +
        '<tr><td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">방문요양</td><td style="border:1px solid #0F172A;padding:4px;font-weight:700;">인지활동·정서지원</td><td style="border:1px solid #0F172A;padding:4px;">인지자극·회상훈련(인지기능 유지), 말벗·격려·의사소통 지원, 보호자 안부 및 정서적 안정 도모</td><td style="border:1px solid #0F172A;padding:4px;text-align:center;">매 방문 시<br>(60분 내외)</td></tr>' +
        '<tr><td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">방문요양</td><td style="border:1px solid #0F172A;padding:4px;font-weight:700;">일상생활 함께하기</td><td style="border:1px solid #0F172A;padding:4px;">수급자 식사 준비·설거지, 생활공간 청결·환기, 세탁, 생필품 구매·외출·병원 동행(수급자 본인 중심)</td><td style="border:1px solid #0F172A;padding:4px;text-align:center;">매 방문 시<br>(필요 시)</td></tr>';
    }
    if (hasBath) {
      domainRows += '<tr><td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">방문목욕</td><td style="border:1px solid #0F172A;padding:4px;font-weight:700;">목욕 및 위생관리</td><td style="border:1px solid #0F172A;padding:4px;">목욕 전·후 활력징후 확인, 2인 요양보호사 안전 목욕(차량/가정내), 피부·욕창 상태 점검 및 보습·환의</td><td style="border:1px solid #0F172A;padding:4px;text-align:center;">계획 요일<br>(회당 60분+)</td></tr>';
    }
    if (hasNurse) {
      domainRows += '<tr><td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">방문간호</td><td style="border:1px solid #0F172A;padding:4px;font-weight:700;">간호처치·건강관리</td><td style="border:1px solid #0F172A;padding:4px;">방문간호지시서에 따른 활력징후 측정, 투약관리, 상처·도뇨관·비위관 관리 및 건강상태 상담</td><td style="border:1px solid #0F172A;padding:4px;text-align:center;">지시서 기준<br>(계획 횟수)</td></tr>';
    }

    var costRows = sm.items.map(function (it) {
      var itemCopay = Math.floor((it.lineTotal * (sm.ratePct / 100)) / 10) * 10;
      var itemNhis = Math.max(0, it.lineTotal - itemCopay);
      return '<tr>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:center;font-weight:800;">' + _esc(it.svcType) + '</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;">' + _esc(it.label) + ' (' + _esc(it.start) + '~' + _esc(it.end) + ')</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:right;">' + _won(it.fee) + '</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:center;">약 ' + it.estVisits + '회</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:right;">' + _won(it.lineTotal) + '</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:right;">' + _won(itemNhis) + '</td>' +
        '<td style="border:1px solid #0F172A;padding:4px;text-align:right;font-weight:800;">' + _won(itemCopay) + '</td>' +
        '</tr>';
    }).join('');

    var planSignTable =
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;font-size:9.8px;margin-top:5px;">' +
      '<colgroup><col style="width:25%;"><col style="width:25%;"><col style="width:25%;"><col style="width:25%;"></colgroup>' +
      '<tr>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">작성자 (사회복지사)</th>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">장기요양기관장 (직인)</th>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">수급자 (이용자)</th>' +
      '<th style="background:#F1F5F9;border:1px solid #0F172A;padding:4px;">보호자 (관계: ' + _esc(c['수급자와의 관계'] || '가족') + ')</th>' +
      '</tr>' +
      '<tr>' +
      '<td style="height:44px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.swSign + '<div style="font-size:8.8px;color:#334155;">' + _esc(pt.swNm) + '</div></td>' +
      '<td style="height:44px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.dirSign + '<div style="font-size:8.8px;color:#334155;">' + _esc(pt.ag.ceo || pt.ag.name) + '</div></td>' +
      '<td style="height:44px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.pSign + '<div style="font-size:8.8px;color:#334155;">' + _esc(pt.nm) + '</div></td>' +
      '<td style="height:44px;border:1px solid #0F172A;text-align:center;vertical-align:middle;padding:2px;">' + pt.gSign + '<div style="font-size:8.8px;color:#334155;">' + _esc(pt.gNm) + '</div></td>' +
      '</tr></table>';

    return _a4PageWrap(
      '<div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:#334155;margin-bottom:4px;">' +
      '<span>■ 국민건강보험공단 장기요양급여 제공계획서 (표준서식 · 기관평가 15)</span>' +
      '<span>작성구분: <b>' + chk(isFirst) + ' 최초</b> &nbsp;' + chk(isChange) + ' 변경 &nbsp;' + chk(isRegular) + ' 정기(재작성)</span>' +
      '</div>' +
      '<div style="text-align:center;border-bottom:2px double #0F172A;padding-bottom:6px;margin-bottom:7px;">' +
      '<h2 style="font-size:17px;font-weight:900;margin:0;letter-spacing:3px;color:#0F172A;">장기요양급여 제공계획서</h2>' +
      '<div style="font-size:9.8px;margin-top:4px;color:#1E293B;font-weight:700;">' +
      '급여종류: ' + chk(hasCare && !hasFam) + ' 방문요양 &nbsp;&nbsp;' + chk(hasFam) + ' 가족요양 &nbsp;&nbsp;' + chk(hasBath) + ' 방문목욕 &nbsp;&nbsp;' + chk(hasNurse) + ' 방문간호 &nbsp;&nbsp;' + chk(hasCog) + ' 인지활동' +
      '</div>' +
      '</div>' +

      '<div style="font-size:10.5px;font-weight:900;margin-bottom:3px;">1. 수급자 및 장기요양기관 기본정보</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:6px;font-size:9.6px;">' +
      '<colgroup><col style="width:16%;"><col style="width:34%;"><col style="width:16%;"><col style="width:34%;"></colgroup>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">수급자 성명</th><td style="border:1px solid #0F172A;padding:3.5px;"><b>' + _esc(pt.nm) + '</b> (' + _esc(c['수급자생년월일'] || '-') + ')</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">장기요양인정번호</th><td style="border:1px solid #0F172A;padding:3.5px;"><b>' + _esc(pt.cert) + '</b> (' + _esc(sm.grade) + ')</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">인정유효기간</th><td style="border:1px solid #0F172A;padding:3.5px;">' + _esc(c['인정유효기간 시작'] || '-') + ' ~ ' + _esc(c['인정유효기간 종료'] || '-') + '</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">본인부담·한도액</th><td style="border:1px solid #0F172A;padding:3.5px;"><b>' + _esc(copayKind) + '</b> · 월한도 <b>' + _won(sm.limitAmt) + '</b></td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">수급자 주소·연락</th><td colspan="3" style="border:1px solid #0F172A;padding:3.5px;">' + _esc(c['수급자 주소'] || '-') + ' (' + _esc(c['수급자 연락처'] || '-') + ')</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">보호자(대리인)</th><td style="border:1px solid #0F172A;padding:3.5px;"><b>' + _esc(pt.gNm) + '</b> (' + _esc(c['수급자와의 관계'] || '가족') + ' · ' + _esc(c['보호자 연락처'] || '-') + ')</td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">제공기관·작성자</th><td style="border:1px solid #0F172A;padding:3.5px;"><b>' + _esc(pt.ag.name) + '</b> (' + _esc(pt.ag.code) + ') · ' + _esc(pt.swNm) + '</td></tr>' +
      '</table>' +

      '<div style="font-size:10.5px;font-weight:900;margin-bottom:3px;">2. 급여제공 기간 · 욕구사정 요약 및 급여목표</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:6px;font-size:9.5px;">' +
      '<colgroup><col style="width:18%;"><col style="width:32%;"><col style="width:18%;"><col style="width:32%;"></colgroup>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">계획 적용기간</th><td style="border:1px solid #0F172A;padding:3.5px;"><b>' + _esc(pt.stDt) + ' ~ ' + _esc(pt.edDt) + '</b></td><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">수립일 / 재평가일</th><td style="border:1px solid #0F172A;padding:3.5px;">' + _esc(pt.stDt) + ' / ' + _esc(nextEvalDt || '-') + '</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">욕구사정 요약</th><td colspan="3" style="border:1px solid #0F172A;padding:3.5px;">' + _esc(sm.needsText) + '</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">단기 급여목표</th><td colspan="3" style="border:1px solid #0F172A;padding:3.5px;">규칙적 방문을 통한 개인위생·영양·복약 지원, 낙상·욕창 예방 및 신체·정서 안정 유지</td></tr>' +
      '<tr><th style="background:#F1F5F9;border:1px solid #0F172A;padding:3.5px;">장기 급여목표</th><td colspan="3" style="border:1px solid #0F172A;padding:3.5px;">잔존 신체·인지기능 유지 및 가정 내 자립생활 지속 지원 (가족 부양부담 경감)</td></tr>' +
      '</table>' +

      '<div style="font-size:10.5px;font-weight:900;margin-bottom:3px;">3. 장기요양급여 세부 제공계획</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:6px;font-size:9.3px;">' +
      '<colgroup><col style="width:12%;"><col style="width:18%;"><col style="width:54%;"><col style="width:16%;"></colgroup>' +
      '<thead><tr style="background:#EFF6FF;"><th style="border:1px solid #0F172A;padding:3.5px;">급여종류</th><th style="border:1px solid #0F172A;padding:3.5px;">급여 영역</th><th style="border:1px solid #0F172A;padding:3.5px;">구체적 급여제공 내용 및 유의사항</th><th style="border:1px solid #0F172A;padding:3.5px;">제공빈도·시간</th></tr></thead>' +
      '<tbody>' + domainRows + '</tbody>' +
      '</table>' +

      '<div style="font-size:10.5px;font-weight:900;margin-bottom:3px;">4. 주간 요일별 급여제공 일정표</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:6px;font-size:9px;text-align:center;">' +
      '<colgroup><col style="width:14.28%;"><col style="width:14.28%;"><col style="width:14.28%;"><col style="width:14.28%;"><col style="width:14.28%;"><col style="width:14.28%;"><col style="width:14.32%;"></colgroup>' +
      '<thead><tr style="background:#F1F5F9;"><th style="border:1px solid #0F172A;padding:3px;">월</th><th style="border:1px solid #0F172A;padding:3px;">화</th><th style="border:1px solid #0F172A;padding:3px;">수</th><th style="border:1px solid #0F172A;padding:3px;">목</th><th style="border:1px solid #0F172A;padding:3px;">금</th><th style="border:1px solid #0F172A;padding:3px;color:#1D4ED8;">토</th><th style="border:1px solid #0F172A;padding:3px;color:#DC2626;">일</th></tr></thead>' +
      '<tbody><tr>' +
      ['월', '화', '수', '목', '금', '토', '일'].map(function (d) {
        var cell = weekMap[d].length ? weekMap[d].join('<hr style="border:none;border-top:1px dashed #CBD5E1;margin:2px 0;">') : '<span style="color:#94A3B8;">-</span>';
        return '<td style="border:1px solid #0F172A;padding:3.5px;vertical-align:top;">' + cell + '</td>';
      }).join('') +
      '</tr></tbody></table>' +

      '<div style="font-size:10.5px;font-weight:900;margin-bottom:3px;">5. 월 급여비용 및 본인부담금 산정 내역 (10원 미만 절사)</div>' +
      '<table style="width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:6px;font-size:9.2px;">' +
      '<colgroup><col style="width:12%;"><col style="width:27%;"><col style="width:13%;"><col style="width:10%;"><col style="width:13%;"><col style="width:13%;"><col style="width:12%;"></colgroup>' +
      '<thead><tr style="background:#EFF6FF;"><th style="border:1px solid #0F172A;padding:3px;">급여종류</th><th style="border:1px solid #0F172A;padding:3px;">수가기준·시간</th><th style="border:1px solid #0F172A;padding:3px;">1회 수가</th><th style="border:1px solid #0F172A;padding:3px;">월 횟수</th><th style="border:1px solid #0F172A;padding:3px;">월 총비용</th><th style="border:1px solid #0F172A;padding:3px;">공단부담</th><th style="border:1px solid #0F172A;padding:3px;">본인부담</th></tr></thead>' +
      '<tbody>' + costRows +
      '<tr style="background:#F8FAFC;font-weight:900;"><td colspan="4" style="border:1px solid #0F172A;padding:3.5px;">월 한도액: ' + _won(sm.limitAmt) + ' · 적용 본인부담률: ' + _esc(cpRate) + (sm.excessAmt > 0 ? ' · <span style="color:#DC2626;">한도초과 ' + _won(sm.excessAmt) + '</span>' : ' (한도 내)') + '</td><td style="border:1px solid #0F172A;padding:3.5px;text-align:right;">' + _won(sm.totalGross) + '</td><td style="border:1px solid #0F172A;padding:3.5px;text-align:right;">' + _won(sm.nhisPay) + '</td><td style="border:1px solid #0F172A;padding:3.5px;text-align:right;color:#1E3A8A;">' + _won(sm.totalCopay) + '</td></tr>' +
      '</tbody></table>' +

      '<div style="font-size:9px;line-height:1.4;border:1px solid #CBD5E1;background:#F8FAFC;padding:5px 7px;">' +
      '<b>6. 특이사항 및 안전·응급 안내:</b> 서비스 중 응급상황 발생 시 즉시 보호자 연락 및 119 이송 조치를 우선 시행하며, 일정 변경·취소 시 최소 1일 전 기관에 통지합니다. 실제 월 급여비용 및 본인부담금은 당월 공단 일정 및 실제 제공내역(RFID) 기준으로 최종 정산됩니다.' +
      '</div>' +
      '</div>' +

      '<div>' +
      '<div style="font-size:9.5px;line-height:1.45;text-align:center;font-weight:800;margin:4px 0;">' +
      '위와 같이 장기요양급여 제공계획을 수립하여 수급자(또는 보호자)에게 급여의 종류·내용·횟수·시간 및 본인부담금 산정 내역을 충분히 설명하였으며, 수급자(또는 보호자)는 이에 동의합니다.<br>' +
      '작성 · 설명일자: <b>' + _esc(signedDateDisp) + '</b>' +
      '</div>' +
      planSignTable +
      '</div>'
    );
  };

  // 3. 입소·이용 시 필수 제공 동의서 3종 정식 서식
  window.buildClientConsentFormsDocHtml = function (c) {
    c = c || {};
    var pt = _partyInfo(c);
    var sm = _hcCalcClientPlanSummary(c);
    var cpRate = c['본인부담율'] || (sm.ratePct + '%');
    var payWay = c['본인부담금 납부 방법'] || '자동이체';

    return _a4PageWrap(
      '<div>' +
      '<div style="text-align:center;border-bottom:2px double #0F172A;padding-bottom:7px;margin-bottom:8px;">' +
      '<div style="font-size:10px;color:#475569;">' + _esc(pt.ag.name) + ' (' + _esc(pt.ag.code) + ') · 수급자 ' + _esc(pt.nm) + ' (' + _esc(pt.cert) + ')</div>' +
      '<h2 style="font-size:15.5px;font-weight:900;margin:3px 0 0;color:#0F172A;">장기요양 이용 필수 동의서 · 안내 확인서 (3종)</h2>' +
      '</div>' +

      '<div style="border:1px solid #0F172A;padding:8px;margin-bottom:8px;background:#F8FAFC;">' +
      '<div style="font-size:11px;font-weight:900;color:#1E3A8A;margin-bottom:4px;">[동의서 1] 개인정보 및 민감정보 수집·이용·제3자 제공 동의서</div>' +
      '<div style="font-size:9.5px;line-height:1.5;color:#1E293B;">' +
      '1. <b>수집·이용 목적:</b> 노인장기요양보험 급여제공계약, 급여제공계획 수립, RFID 전송·급여비용 청구, 급여제공기록지 및 본인부담금 명세서 안내·발송<br>' +
      '2. <b>수집 항목:</b> 성명, 생년월일, 연락처, 주소, 장기요양인정번호·등급, 보호자 정보, 건강상태·병력·욕구사정·전자서명 정보<br>' +
      '3. <b>제3자 제공처:</b> 국민건강보험공단, 관할 지자체(시·군·구청), 연계 의료기관(응급·방문간호지시서)<br>' +
      '4. <b>보유·이용 기간:</b> 관계 법령(노인장기요양보험법 시행규칙)에 따라 급여 종료 후 <b>5년간</b> 보존 후 파기<br>' +
      '5. <b>동의 거부권 고지:</b> 개인정보 제공에 동의하지 않을 권리가 있으나, 미동의 시 장기요양급여 청구 및 계약 이행이 제한될 수 있습니다.<br>' +
      '<b>▶ 위 개인정보 및 민감정보 수집·이용·제3자 제공에 동의합니다. &nbsp;&nbsp;[ ✓ 동의함 ]</b>' +
      '</div>' +
      '</div>' +

      '<div style="border:1px solid #0F172A;padding:8px;margin-bottom:8px;background:#F8FAFC;">' +
      '<div style="font-size:11px;font-weight:900;color:#1E3A8A;margin-bottom:4px;">[동의서 2] 수급자·종사자 인권보호 및 노인학대 예방 안내 확인서</div>' +
      '<div style="font-size:9.5px;line-height:1.5;color:#1E293B;">' +
      '1. <b>수급자 인권보장:</b> 수급자는 존엄성과 자기결정권, 사생활 보호, 차별받지 않을 권리를 가지며, 신체적·정서적·성적·경제적 학대 및 방임으로부터 보호받습니다.<br>' +
      '2. <b>노인학대 신고 안내:</b> 노인학대가 의심되거나 발생한 경우 누구든지 <b>노인보호전문기관(1577-1389)</b> 또는 경찰서(112)에 즉시 신고할 수 있습니다.<br>' +
      '3. <b>종사자 인권보호:</b> 종사자에 대한 폭언·폭행·성희롱·부당한 가사요구 등은 금지되며, 발생 시 서비스 제한 또는 계약 해지 사유가 될 수 있습니다.<br>' +
      '4. <b>고충처리 창구:</b> 고충·건의사항은 기관 담당 사회복지사(<b>' + _esc(pt.swNm) + '</b>)에게 언제든 제기할 수 있습니다.<br>' +
      '<b>▶ 위 수급자·종사자 인권보호지침 및 노인학대 예방 안내를 충분히 설명 듣고 확인합니다. &nbsp;&nbsp;[ ✓ 확인함 ]</b>' +
      '</div>' +
      '</div>' +

      '<div style="border:1px solid #0F172A;padding:8px;margin-bottom:8px;background:#F8FAFC;">' +
      '<div style="font-size:11px;font-weight:900;color:#1E3A8A;margin-bottom:4px;">[동의서 3] 본인부담금·비급여 및 연명의료결정제도 안내 확인서</div>' +
      '<div style="font-size:9.5px;line-height:1.5;color:#1E293B;">' +
      '1. <b>법정 본인부담금 안내:</b> 수급자의 본인부담률은 <b>' + _esc(cpRate) + '</b>이며, 월 한도액(<b>' + _won(sm.limitAmt) + '</b>) 초과분은 전액 본인부담입니다. 납부방법은 <b>' + _esc(payWay) + '</b>입니다.<br>' +
      '2. <b>법령 준수 안내:</b> 「노인장기요양보험법」 제35조의2에 따라 본인부담금의 면제·할인 및 금품 제공은 엄격히 금지됩니다.<br>' +
      '3. <b>비급여 안내:</b> 비급여 항목 발생 시 사전에 항목과 비용을 고지하고 별도 서면 동의를 받습니다.<br>' +
      '4. <b>연명의료결정제도 안내:</b> 「연명의료결정법」에 따른 사전연명의료의향서 작성 및 상담기관(국립연명의료관리기관 1422-25) 안내를 확인하였습니다.<br>' +
      '<b>▶ 위 본인부담금 산정기준·비급여·연명의료결정제도 안내 사항을 확인하고 동의합니다. &nbsp;&nbsp;[ ✓ 확인함 ]</b>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div>' +
      '<div style="text-align:center;font-size:10px;font-weight:800;margin:4px 0;">확인 및 동의일자: <b>' + _esc(pt.stDt) + '</b></div>' +
      _fourSignerTableHtml(pt) +
      '</div>'
    );
  };

  window.buildClientContractBundleDocHtml = function (c) {
    return window.buildClientStandardContractDocHtml(c) +
      '<div style="page-break-before:always;height:14px;"></div>' +
      window.buildClientCarePlanDocHtml(c) +
      '<div style="page-break-before:always;height:14px;"></div>' +
      window.buildClientConsentFormsDocHtml(c);
  };

  function _getClientDocHtmlByTab(c, tabKey) {
    if (tabKey === 'CAREPLAN') return window.buildClientCarePlanDocHtml(c);
    if (tabKey === 'CONSENT') return window.buildClientConsentFormsDocHtml(c);
    return window.buildClientStandardContractDocHtml(c);
  }
  function _getClientDocTitleByTab(nm, tabKey) {
    if (tabKey === 'CAREPLAN') return '장기요양급여 제공계획서 (' + nm + ')';
    if (tabKey === 'CONSENT') return '장기요양 필수 동의서 3종 (' + nm + ')';
    return '재가장기요양급여 표준약관 계약서 (' + nm + ')';
  }

  // 모달 미리보기 (표준약관 계약서 / 급여제공계획서 / 필수 동의서 3종 탭 전환)
  window.openClientContractFullPreviewModal = function (pName, directObj, initTab) {
    var c = directObj || (typeof getOrCreateClientContractRecord === 'function' ? getOrCreateClientContractRecord(pName || ((typeof APP !== 'undefined' && APP.userName) || '')) : {});
    var nm = c['수급자성명'] || pName || '수급자';
    var tabKey = (initTab === 'CAREPLAN' || initTab === 'CONSENT') ? initTab : 'CONTRACT';
    window._hcPreviewClientObj = c;
    window._hcPreviewClientName = nm;
    window._hcPreviewClientTab = tabKey;

    var tabBarHtml = '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:8px;">' +
      '<button type="button" class="btn btn-xs ' + (tabKey === 'CONTRACT' ? 'btn-pri' : '') + '" onclick="openClientContractFullPreviewModal(\'' + _esc(nm).replace(/'/g, "\\'") + '\', window._hcPreviewClientObj, \'CONTRACT\')">표준약관 계약서</button>' +
      '<button type="button" class="btn btn-xs ' + (tabKey === 'CAREPLAN' ? 'btn-pri' : '') + '" onclick="openClientContractFullPreviewModal(\'' + _esc(nm).replace(/'/g, "\\'") + '\', window._hcPreviewClientObj, \'CAREPLAN\')">급여제공계획서</button>' +
      '<button type="button" class="btn btn-xs ' + (tabKey === 'CONSENT' ? 'btn-pri' : '') + '" onclick="openClientContractFullPreviewModal(\'' + _esc(nm).replace(/'/g, "\\'") + '\', window._hcPreviewClientObj, \'CONSENT\')">필수 동의서 3종</button>' +
      '</div>';

    var docHtml = _getClientDocHtmlByTab(c, tabKey);
    var safeNm = _esc(nm).replace(/'/g, "\\'");
    var role = (typeof APP !== 'undefined' && APP) ? APP.role : 'SW';
    var editBtn = role === 'SW'
      ? (tabKey === 'CAREPLAN'
          ? '<button type="button" class="btn btn-outline" onclick="openClientCarePlanSignModal(\'' + safeNm + '\', \'SW\')">대면 서명 받기</button><button type="button" class="btn" onclick="openClientContractEditorModal(\'' + safeNm + '\')">내용 수정</button>'
          : '<button type="button" class="btn btn-outline" onclick="openClientContractEditorModal(\'' + safeNm + '\')">내용·서명 수정</button>')
      : (tabKey === 'CAREPLAN'
          ? '<button type="button" class="btn btn-outline" onclick="openClientCarePlanSignModal(\'' + safeNm + '\', \'PATIENT\')">내 급여제공계획서 서명하기</button>'
          : '<button type="button" class="btn btn-outline" onclick="openPatientSelfContractSignModal(\'' + safeNm + '\')">내 전자서명 하기</button>');
    var prtIcon = (typeof IC !== 'undefined' && IC && IC.prt) ? IC.prt : '';
    var footHtml = '<button type="button" class="btn" onclick="closeAppModal()">닫기</button>' +
      editBtn +
      '<button type="button" class="btn btn-blue" onclick="printDoc(\'' + _esc(_getClientDocTitleByTab(nm, tabKey)).replace(/'/g, "\\'") + '\', _hcGetCurPreviewDocHtml(), \'portrait\', { standaloneDoc: true })">' + prtIcon + '현재 서류 인쇄</button>' +
      '<button type="button" class="btn btn-pri" onclick="printDoc(\'장기요양 계약·계획·동의서 합본 (' + safeNm + ')\', buildClientContractBundleDocHtml(window._hcPreviewClientObj), \'portrait\', { standaloneDoc: true })">' + prtIcon + '3종 합본 인쇄</button>';

    if (typeof openAppModal === 'function') {
      openAppModal(_getClientDocTitleByTab(nm, tabKey), tabBarHtml + docHtml, footHtml);
    } else if (typeof openModal === 'function') {
      openModal(_getClientDocTitleByTab(nm, tabKey), tabBarHtml + docHtml, footHtml, '880px');
    }
  };
  window._hcGetCurPreviewDocHtml = function () {
    return _getClientDocHtmlByTab(window._hcPreviewClientObj || {}, window._hcPreviewClientTab || 'CONTRACT');
  };
  window.openClientCarePlanFullPreviewModal = function (pName, directObj) {
    window.openClientContractFullPreviewModal(pName, directObj, 'CAREPLAN');
  };
  window.openClientConsentFormsPreviewModal = function (pName, directObj) {
    window.openClientContractFullPreviewModal(pName, directObj, 'CONSENT');
  };

  window._hcLoadSavedCarePlanSigns = function (pName) {
    var c = (typeof getOrCreateClientContractRecord === 'function') ? getOrCreateClientContractRecord(pName || '') : {};
    var nm = c['수급자성명'] || pName || '수급자';
    var gNm = c['보호자 성명'] || nm;
    var swNm = c['담당자'] || ((typeof APP !== 'undefined' && APP && APP.userName) || '') || '담당 사회복지사';
    var pSvg = c.carePlanPatientSignSvg || c.patientSignSvg || (typeof getSavedSignature === 'function' ? getSavedSignature(nm) : '') || '';
    var gSvg = c.carePlanGuardianSignSvg || c.guardianSignSvg || (typeof getSavedSignature === 'function' ? getSavedSignature(gNm) : '') || '';
    var swSvg = c.carePlanSwSignSvg || c.swSignSvg || (typeof getSavedSignature === 'function' ? getSavedSignature(swNm) : '') || '';
    if (typeof initSignCanvas === 'function') {
      if (document.getElementById('cp-p-sign')) initSignCanvas('cp-p-sign', pSvg, nm);
      if (document.getElementById('cp-g-sign')) initSignCanvas('cp-g-sign', gSvg, gNm);
      if (document.getElementById('cp-sw-sign')) initSignCanvas('cp-sw-sign', swSvg, swNm);
    }
    if (typeof showToast === 'function') showToast('저장된 서명을 불러왔습니다.');
  };

  window.openClientCarePlanSignModal = function (pName, mode) {
    var curRole = (typeof APP !== 'undefined' && APP && APP.role) ? APP.role : 'SW';
    var signMode = (mode === 'SW' || mode === 'PATIENT') ? mode : (curRole === 'SW' ? 'SW' : 'PATIENT');
    var nm = pName || ((typeof APP !== 'undefined' && APP && APP.userName) || '') || '수급자';
    var c = (typeof getOrCreateClientContractRecord === 'function') ? getOrCreateClientContractRecord(nm) : {};
    var gNm = c['보호자 성명'] || nm;
    var swNm = c['담당자'] || ((typeof APP !== 'undefined' && APP && APP.userName) || '') || '담당 사회복지사';
    var safeNm = _esc(nm).replace(/'/g, "\\'");
    var pSvg = c.carePlanPatientSignSvg || c.patientSignSvg || '';
    var gSvg = c.carePlanGuardianSignSvg || c.guardianSignSvg || '';
    var swSvg = c.carePlanSwSignSvg || c.swSignSvg || '';

    var swHeaderBar = signMode === 'SW'
      ? '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:8px 10px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;margin-bottom:8px;flex-wrap:wrap;">' +
        '<span style="font-size:11.5px;font-weight:800;color:#1E3A8A;">사회복지사 현장 대면 서명 받기 (수급자·보호자·복지사)</span>' +
        '<button type="button" class="btn btn-xs btn-blue" onclick="_hcLoadSavedCarePlanSigns(\'' + safeNm + '\')">저장서명 일괄 불러오기</button>' +
        '</div>'
      : '<div style="padding:8px 10px;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;margin-bottom:8px;font-size:11.5px;font-weight:800;color:#1E3A8A;">아래 장기요양급여 제공계획서 내용을 확인하신 후 전자서명을 입력해 주세요.</div>';

    var signPads = (typeof renderSignPadBlock === 'function')
      ? renderSignPadBlock('cp-p-sign', '1. 수급자(이용자) 서명', nm, pSvg) +
        renderSignPadBlock('cp-g-sign', '2. 보호자(대리인) 서명', gNm, gSvg) +
        (signMode === 'SW' ? renderSignPadBlock('cp-sw-sign', '3. 작성자(담당 사회복지사) 서명', swNm, swSvg) : '')
      : '<div style="padding:12px;color:#DC2626;font-size:12px;">서명 패드 모듈을 찾을 수 없습니다.</div>';

    var modalTitle = signMode === 'SW'
      ? ('급여제공계획서 대면 서명 받기 · ' + nm)
      : ('내 급여제공계획서 확인 및 전자서명 · ' + nm);
    var bodyHtml =
      '<div style="max-height:42vh;overflow-y:auto;border:1px solid #CBD5E1;border-radius:8px;padding:6px;margin-bottom:10px;background:#FFF;">' +
      window.buildClientCarePlanDocHtml(c) +
      '</div>' +
      swHeaderBar +
      signPads;
    var footHtml =
      '<button type="button" class="btn" onclick="closeAppModal()">취소</button>' +
      '<button type="button" class="btn btn-pri" onclick="saveClientCarePlanSign(\'' + safeNm + '\', \'' + signMode + '\')">서명 저장 및 계획서 보기</button>';

    if (typeof openAppModal === 'function') openAppModal(modalTitle, bodyHtml, footHtml);
    if (typeof initSignCanvas === 'function') {
      initSignCanvas('cp-p-sign', pSvg, nm);
      initSignCanvas('cp-g-sign', gSvg, gNm);
      if (signMode === 'SW') initSignCanvas('cp-sw-sign', swSvg, swNm);
    }
  };

  window.saveClientCarePlanSign = async function (pName, mode) {
    var curRole = (typeof APP !== 'undefined' && APP && APP.role) ? APP.role : 'SW';
    var signMode = (mode === 'SW' || mode === 'PATIENT') ? mode : (curRole === 'SW' ? 'SW' : 'PATIENT');
    var c = (typeof getOrCreateClientContractRecord === 'function') ? getOrCreateClientContractRecord(pName) : {};
    var nm = c['수급자성명'] || pName || '수급자';
    var gNm = c['보호자 성명'] || nm;
    var swNm = c['담당자'] || ((typeof APP !== 'undefined' && APP && APP.userName) || '') || '담당 사회복지사';
    var pSg = (typeof getSignDataUrl === 'function') ? getSignDataUrl('cp-p-sign', nm) : '';
    var gSg = (typeof getSignDataUrl === 'function') ? getSignDataUrl('cp-g-sign', gNm) : '';
    var swSg = (signMode === 'SW' && typeof getSignDataUrl === 'function') ? getSignDataUrl('cp-sw-sign', swNm) : '';
    if (!pSg && !gSg) {
      if (typeof showToast === 'function') showToast('수급자 또는 보호자 서명을 입력해 주세요.');
      return;
    }
    if (pSg) {
      c.carePlanPatientSignSvg = pSg;
      if (!c.patientSignSvg) c.patientSignSvg = pSg;
    }
    if (gSg) {
      c.carePlanGuardianSignSvg = gSg;
      if (!c.guardianSignSvg) c.guardianSignSvg = gSg;
    }
    if (swSg) {
      c.carePlanSwSignSvg = swSg;
      if (!c.swSignSvg) c.swSignSvg = swSg;
    }
    c.carePlanSignedAt = _today();
    c['제공계획서'] = 'TRUE';
    if (typeof APP !== 'undefined' && APP && APP.data) {
      if (!Array.isArray(APP.data.clientChecks)) APP.data.clientChecks = [];
      var idx = APP.data.clientChecks.findIndex(function (x) { return x && x['수급자성명'] === nm; });
      if (idx >= 0) APP.data.clientChecks[idx] = c;
      else APP.data.clientChecks.unshift(c);
    }
    if (typeof erpUpsertRows === 'function') {
      await erpUpsertRows('수급자관리체크', [c], signMode === 'SW' ? '사회복지사 대면 급여제공계획서 서명' : '수급자·보호자 급여제공계획서 서명', nm);
    }
    if (typeof closeAppModal === 'function') closeAppModal();
    if (typeof renderApp === 'function') renderApp();
    window.openClientCarePlanFullPreviewModal(nm, c);
    if (typeof showToast === 'function') showToast('급여제공계획서 전자서명이 저장되었습니다.');
  };

  // 수급자·보호자 전용 탭 (계약서 / 급여제공계획서 / 필수 동의서 3종 전환)
  window._patientDocSubTab = window._patientDocSubTab || 'CONTRACT';
  window.renderPatientContractTab = function (initSub) {
    if (initSub === 'CONTRACT' || initSub === 'CAREPLAN' || initSub === 'CONSENT') {
      window._patientDocSubTab = initSub;
    }
    var sub = window._patientDocSubTab || 'CONTRACT';
    var nm = (typeof APP !== 'undefined' && APP && APP.userName) || '수급자';
    var c = (typeof getOrCreateClientContractRecord === 'function') ? getOrCreateClientContractRecord(nm) : {};
    var sm = _hcCalcClientPlanSummary(c);
    var chkCnt = (typeof CLIENT_CONTRACT_CHK_16 !== 'undefined' && typeof isTruthyChk === 'function')
      ? CLIENT_CONTRACT_CHK_16.filter(function (k) { return isTruthyChk(c[k]); }).length
      : 16;
    var safeNm = _esc(nm).replace(/'/g, "\\'");
    var prtIcon = (typeof IC !== 'undefined' && IC && IC.prt) ? IC.prt : '';
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return;
    mainEl.innerHTML =
      '<div class="card" style="padding:8px 10px;margin-bottom:8px;">' +
      '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;">' +
      '<button type="button" class="btn btn-xs ' + (sub === 'CONTRACT' ? 'btn-pri' : '') + '" onclick="renderPatientContractTab(\'CONTRACT\')">표준약관 계약서</button>' +
      '<button type="button" class="btn btn-xs ' + (sub === 'CAREPLAN' ? 'btn-pri' : '') + '" onclick="renderPatientContractTab(\'CAREPLAN\')">급여제공계획서</button>' +
      '<button type="button" class="btn btn-xs ' + (sub === 'CONSENT' ? 'btn-pri' : '') + '" onclick="renderPatientContractTab(\'CONSENT\')">필수 동의서 3종</button>' +
      '</div></div>' +
      '<div class="toolbar">' +
      '<div class="toolbar-left">' +
      (sub === 'CAREPLAN'
        ? '<button type="button" class="btn btn-xs btn-pri" onclick="openClientCarePlanSignModal(\'' + safeNm + '\', \'PATIENT\')">내 급여제공계획서 서명하기</button>'
        : '<button type="button" class="btn btn-xs btn-pri" onclick="openPatientSelfContractSignModal(\'' + safeNm + '\')">내 계약서·동의서 서명하기</button>') +
      '</div>' +
      '<div class="toolbar-right" style="display:flex;gap:5px;flex-wrap:wrap;">' +
      '<button type="button" class="btn btn-xs" onclick="printDoc(\'' + _esc(_getClientDocTitleByTab(nm, sub)).replace(/'/g, "\\'") + '\', _hcBuildPatientCurTabDoc(\'' + safeNm + '\',\'' + sub + '\'), \'portrait\', { standaloneDoc: true })">' + prtIcon + '현재 서류 인쇄</button>' +
      '<button type="button" class="btn btn-xs btn-blue" onclick="printDoc(\'장기요양 계약·계획·동의서 합본 (' + safeNm + ')\', buildClientContractBundleDocHtml(getOrCreateClientContractRecord(\'' + safeNm + '\')), \'portrait\', { standaloneDoc: true })">' + prtIcon + '3종 합본 인쇄</button>' +
      '</div></div>' +
      '<div class="card" style="margin-bottom:8px;">' +
      '<div class="card-hd">' +
      '<span class="card-tit">내 장기요양 급여계약·제공계획 요약 (' + _esc(nm) + ' 수급자)</span>' +
      '<span class="bdg bdg-ok">체크 ' + chkCnt + '/16 완료</span>' +
      '</div>' +
      '<div style="font-size:12px;color:var(--sub);line-height:1.6;">' +
      '• <b>인정번호 / 등급 / 월 한도액</b>: ' + _esc(c['장기요양인정번호'] || '-') + ' (' + _esc(sm.grade) + ' · 월한도 ' + _won(sm.limitAmt) + ')<br>' +
      '• <b>계약기간 / 담당복지사</b>: ' + _esc(c['서비스 개시일'] || '-') + ' ~ ' + _esc(c['계약종료일'] || '-') + ' (담당: ' + _esc(c['담당자'] || '-') + ' 사회복지사)<br>' +
      '• <b>이용 서비스 / 월 예상 본인부담</b>: ' + _esc(c['제공 서비스명, 요일, 시간'] || '-') + ' · 본인부담(' + _esc(c['본인부담율'] || (sm.ratePct + '%')) + ') 약 <b>' + _won(sm.totalCopay) + '</b>' +
      '</div></div>' +
      '<div class="card" style="padding:8px;">' + _getClientDocHtmlByTab(c, sub) + '</div>';
    if (window._hcOptimizeMobileDocs) window._hcOptimizeMobileDocs(mainEl);
  };
  window._hcBuildPatientCurTabDoc = function (nm, sub) {
    var c = (typeof getOrCreateClientContractRecord === 'function') ? getOrCreateClientContractRecord(nm) : {};
    return _getClientDocHtmlByTab(c, sub);
  };
  window.renderPatientCarePlanTab = function () {
    window.renderPatientContractTab('CAREPLAN');
  };

  // 사회복지사용 급여제공계획서 관리 전용 카테고리 (SW_CAREPLAN)
  window._swCarePlanMgrFilter = window._swCarePlanMgrFilter || 'ALL';
  window._swCarePlanSearch = window._swCarePlanSearch || '';
  window._swCarePlanSignFilter = window._swCarePlanSignFilter || 'ALL';
  window.renderSwCarePlanTab = function (onlyResults) {
    var cListAll = (typeof getAllMergedClientContractList === 'function') ? getAllMergedClientContractList() : [];
    var q = String(window._swCarePlanSearch || '').trim().toLowerCase();
    var canAllSw = (typeof hasFullSwViewPerm === 'function' && typeof APP !== 'undefined') ? hasFullSwViewPerm(APP.userName) : true;
    var sws = (typeof getFieldSwList === 'function') ? getFieldSwList() : [];
    if (!canAllSw && typeof APP !== 'undefined' && APP.role === 'SW' && APP.userName) {
      window._swCarePlanMgrFilter = APP.userName;
    }
    var baseBySw = cListAll.filter(function (c) {
      var nm = c['수급자성명'] || '';
      var sw = (typeof getAssignedSwForPatient === 'function' ? getAssignedSwForPatient(nm) : '') || c['담당자'] || '미지정';
      if (!canAllSw && typeof APP !== 'undefined' && APP.role === 'SW' && APP.userName) return sw === APP.userName;
      if (window._swCarePlanMgrFilter !== 'ALL' && sw !== window._swCarePlanMgrFilter) return false;
      return true;
    });
    var signedCnt = baseBySw.filter(function (c) {
      var nm = c['수급자성명'] || '';
      return Boolean(c.patientSignSvg || c.guardianSignSvg || (typeof getSavedSignature === 'function' && getSavedSignature(nm)));
    }).length;
    var unsignedCnt = baseBySw.length - signedCnt;
    var filtered = baseBySw.filter(function (c) {
      var nm = c['수급자성명'] || '';
      var sw = (typeof getAssignedSwForPatient === 'function' ? getAssignedSwForPatient(nm) : '') || c['담당자'] || '미지정';
      var signed = Boolean(c.patientSignSvg || c.guardianSignSvg || (typeof getSavedSignature === 'function' && getSavedSignature(nm)));
      if (window._swCarePlanSignFilter === 'SIGNED' && !signed) return false;
      if (window._swCarePlanSignFilter === 'UNSIGNED' && signed) return false;
      if (q && (nm + ' ' + (c['장기요양인정번호'] || '') + ' ' + sw + ' ' + (c['제공 서비스명, 요일, 시간'] || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var lim = q ? filtered.length : Number(window._swCarePlanLimit || 50);
    var disp = filtered.slice(0, lim);
    var rowsHtml = disp.map(function (c) {
      var nm = c['수급자성명'] || '-';
      var safeNm = _esc(nm).replace(/'/g, "\\'");
      var sw = (typeof getAssignedSwForPatient === 'function' ? getAssignedSwForPatient(nm) : '') || c['담당자'] || '-';
      var sm = _hcCalcClientPlanSummary(c);
      var hasPlanSign = Boolean(c.carePlanPatientSignSvg || c.carePlanGuardianSignSvg);
      var hasContractSign = Boolean(c.patientSignSvg || c.guardianSignSvg || (typeof getSavedSignature === 'function' && getSavedSignature(nm)));
      var signed = hasPlanSign || hasContractSign;
      var signBadgeTxt = hasPlanSign ? '계획서 서명완료' : (hasContractSign ? '계약서명 연동' : '미서명');
      return '<div class="list-row ' + (signed ? 'done' : '') + '">' +
        '<div class="lr-top">' +
        '<span class="lr-title">' + _esc(nm) + ' (' + _esc(sm.grade) + ') <span style="font-size:11.5px;font-weight:600;color:var(--sub);">· 담당 ' + _esc(sw) + '</span></span>' +
        '<span class="bdg ' + (hasPlanSign ? 'bdg-ok' : (hasContractSign ? 'bdg-info' : 'bdg-wait')) + '">' + signBadgeTxt + '</span>' +
        '</div>' +
        '<div class="lr-meta">인정번호: ' + _esc(c['장기요양인정번호'] || '-') + ' · 적용: ' + _esc(c['서비스 개시일'] || '-') + ' ~ ' + _esc(c['계약종료일'] || '-') + '</div>' +
        '<div style="font-size:11.5px;color:#1E3A8A;font-weight:700;margin-top:3px;">' + _esc(c['제공 서비스명, 요일, 시간'] || sm.svcTypes.join(', ')) + ' · 월 총액 ' + _won(sm.totalGross) + ' (본인부담 ' + _won(sm.totalCopay) + ')</div>' +
        '<div class="lr-acts" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;">' +
        '<button type="button" class="btn btn-xs btn-pri" onclick="openClientCarePlanFullPreviewModal(\'' + safeNm + '\')">급여제공계획서</button>' +
        '<button type="button" class="btn btn-xs btn-blue" onclick="openClientCarePlanSignModal(\'' + safeNm + '\', \'SW\')">서명 받기</button>' +
        '<button type="button" class="btn btn-xs" onclick="openClientContractEditorModal(\'' + safeNm + '\')">계획·내용 수정</button>' +
        '<button type="button" class="btn btn-xs" onclick="printDoc(\'장기요양 계약·계획·동의서 합본 (' + safeNm + ')\', buildClientContractBundleDocHtml(getOrCreateClientContractRecord(\'' + safeNm + '\')), \'portrait\', { standaloneDoc: true })">3종 합본인쇄</button>' +
        '</div></div>';
    }).join('');
    var moreHtml = filtered.length > disp.length
      ? '<div style="display:flex;justify-content:center;gap:6px;padding:10px 4px 2px;"><button type="button" class="btn btn-sm btn-pri" onclick="window._swCarePlanLimit=' + filtered.length + ';renderSwCarePlanTab();">전체 보기 (' + filtered.length + '건)</button></div>'
      : '';
    var resultsHtml = '<div class="card"><div class="card-hd"><span class="card-tit">수급자 급여제공계획서 목록 (' + filtered.length + '건)</span></div>' + (rowsHtml + moreHtml || '<div style="padding:18px;text-align:center;color:var(--muted);">조건에 맞는 급여제공계획서가 없습니다.</div>') + '</div>';
    if (onlyResults) {
      var el = document.getElementById('sw-careplan-results');
      if (el) { el.innerHTML = resultsHtml; return; }
    }
    var swChips = canAllSw
      ? '<div class="chip-scroll" style="margin-bottom:7px;"><button type="button" class="chip ' + (window._swCarePlanMgrFilter === 'ALL' ? 'on' : '') + '" onclick="window._swCarePlanMgrFilter=\'ALL\';renderSwCarePlanTab();">전체 담당 (' + cListAll.length + ')</button>' +
        sws.map(function (s) { return '<button type="button" class="chip ' + (window._swCarePlanMgrFilter === s ? 'on' : '') + '" onclick="window._swCarePlanMgrFilter=\'' + _esc(s).replace(/'/g, "\\'") + '\';renderSwCarePlanTab();">' + _esc(s) + '</button>'; }).join('') + '</div>'
      : '';
    var mainEl = document.getElementById('app-main');
    if (!mainEl) return;
    mainEl.innerHTML =
      '<div class="kpi-bar" style="margin-bottom:8px;">' +
      '<div class="kpi-item" style="cursor:pointer;" onclick="window._swCarePlanSignFilter=\'ALL\';renderSwCarePlanTab();"><div class="lbl">전체 수급자</div><div class="val">' + baseBySw.length + '명</div></div>' +
      '<div class="kpi-item" style="cursor:pointer;" onclick="window._swCarePlanSignFilter=\'SIGNED\';renderSwCarePlanTab();"><div class="lbl">서명 완료</div><div class="val" style="color:var(--pri);">' + signedCnt + '명</div></div>' +
      '<div class="kpi-item" style="cursor:pointer;" onclick="window._swCarePlanSignFilter=\'UNSIGNED\';renderSwCarePlanTab();"><div class="lbl">미서명</div><div class="val" style="color:#D97706;">' + unsignedCnt + '명</div></div>' +
      '</div>' +
      '<div class="card" style="margin-bottom:8px;padding:10px;">' +
      swChips +
      '<input type="search" class="inp" style="height:36px;" placeholder="수급자·인정번호·담당복지사·서비스 검색" value="' + _esc(window._swCarePlanSearch) + '" oninput="window._swCarePlanSearch=this.value;renderSwCarePlanTab(true);">' +
      '</div>' +
      '<div id="sw-careplan-results">' + resultsHtml + '</div>';
  };
})();
