(function () {
    'use strict';

    // ── Per-locale slider ranges and defaults ──────────────────────────
    const PROFILES = {
        'en-IN': {
            loan: { min: 500000, max: 10000000, step: 100000, def: 5000000 },
            pp:   { max: 2000000, step: 50000, def: 500000 },
            rate: { def: 8.5, sliderMin: 1, sliderMax: 15, sliderStep: 0.1 },
            tenure: 20
        },
        'en-US': {
            loan: { min: 50000, max: 1000000, step: 10000, def: 350000 },
            pp:   { max: 100000, step: 1000, def: 10000 },
            rate: { def: 6.75, sliderMin: 2, sliderMax: 12, sliderStep: 0.05 },
            tenure: 30
        }
    };

    // ── State ──────────────────────────────────────────────────────────
    let locale    = 'en-IN';
    let mode      = 'tenure'; // mode for the next one-time prepayment: 'tenure' | 'emi'
    let annualMode = 'tenure'; // mode for the recurring annual prepayment
    let amortOpen = false;
    let chartAmort = null;
    let prepayments = []; // [{month, amount, mode}]

    // ── DOM helpers ────────────────────────────────────────────────────
    const el  = id => document.getElementById(id);
    const set = (id, v) => { el(id).textContent = v; };

    // ── Number helpers ─────────────────────────────────────────────────
    const parse = s => parseFloat(String(s).replace(/[^0-9.]/g, '')) || 0;
    const fmt   = n => Math.round(n).toLocaleString(locale);
    const fmtMonths = m => {
        if (m <= 0) return '0';
        const y = Math.floor(m / 12);
        const mo = m % 12;
        let s = '';
        if (y > 0) s += y + ' yr' + (y > 1 ? 's' : '');
        if (mo > 0) s += (s ? ' ' : '') + mo + ' mo';
        return s || '0';
    };

    // ── Cookie helpers ─────────────────────────────────────────────────
    function getCookie(n) { const m = document.cookie.match('(?:^|; )' + n + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : null; }
    function setCookie(n, v, d) { document.cookie = n + '=' + encodeURIComponent(v) + '; expires=' + new Date(Date.now() + d * 864e5).toUTCString() + '; path=/'; }

    // ── Simulate loan with prepayments ─────────────────────────────────
    // Returns { totalInterest, totalMonths, monthlyData[] }
    // monthlyData: [{year, endBal, annInterest, annPrincipal}]
    // Each prepayment carries its own mode ('tenure' | 'emi'); annualMode applies to the recurring one.
    function simulate(P, annRate, totalMonths, origEmi, ppList, annualPp, annualMode) {
        const r = annRate / (12 * 100);
        let bal = P;
        let emi = origEmi;
        let termEnd = totalMonths; // month the loan is currently scheduled to end
        let totalInterest = 0;
        let month = 0;
        let annI = 0, annP = 0;
        const yearlyData = [];

        // build a map: month -> [{amount, mode}]
        const ppMap = {};
        const addPp = (m, amount, md) => { (ppMap[m] = ppMap[m] || []).push({ amount, mode: md }); };
        ppList.forEach(p => addPp(p.month, p.amount, p.mode));

        // annual recurring: from the prepayment month, every 12 months
        if (annualPp > 0) {
            const startMonth = parseInt(el('pp_month').value) || 12;
            for (let m = startMonth; m <= totalMonths; m += 12) addPp(m, annualPp, annualMode);
        }

        for (let m = 1; m <= totalMonths * 2; m++) { // extra headroom
            if (bal <= 0.5) break;

            // Apply any prepayments at this month (before EMI payment), each in its own mode
            if (ppMap[m]) {
                for (const pp of ppMap[m]) {
                    bal -= Math.min(pp.amount, bal);
                    if (bal <= 0.5) break;
                    if (pp.mode === 'emi') {
                        // Reduce EMI: keep the currently scheduled end month, recompute EMI
                        const rem = termEnd - m + 1;
                        if (rem > 0) emi = bal * r / (1 - Math.pow(1 + r, -rem));
                    } else {
                        // Reduce Tenure: EMI stays fixed; work out the new end month
                        const x = 1 - bal * r / emi;
                        if (x > 0) termEnd = m - 1 + Math.ceil(-Math.log(x) / Math.log(1 + r) - 1e-6);
                    }
                }
                if (bal <= 0.5) { month = m; break; }
            }

            const interest = bal * r;
            const principal = Math.min(emi - interest, bal);
            annI += interest;
            annP += principal;
            bal -= principal;
            totalInterest += interest;
            month = m;

            if (m % 12 === 0) {
                yearlyData.push({
                    year: m / 12,
                    endBal: Math.max(0, bal),
                    annInterest: annI,
                    annPrincipal: annP
                });
                annI = annP = 0;
            }

            if (bal <= 0.5) break;
        }

        // Push partial last year if any remainder
        if (annI > 0) {
            yearlyData.push({
                year: Math.ceil(month / 12),
                endBal: 0,
                annInterest: annI,
                annPrincipal: annP
            });
        }

        return { totalInterest, totalMonths: month, yearlyData, finalEmi: emi };
    }

    // ── Original simulation (no prepayments) ──────────────────────────
    function simulateOrig(P, annRate, tenureYears) {
        const r = annRate / (12 * 100);
        const n = tenureYears * 12;
        const emi = P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
        const totalInterest = emi * n - P;
        const yearlyData = [];
        let bal = P, annI = 0, annP = 0;
        for (let m = 1; m <= n; m++) {
            const interest = bal * r;
            const principal = emi - interest;
            bal -= principal;
            annI += interest; annP += principal;
            if (m % 12 === 0) {
                yearlyData.push({ year: m / 12, endBal: Math.max(0, bal), annInterest: annI, annPrincipal: annP });
                annI = annP = 0;
            }
        }
        return { emi, totalInterest, totalMonths: n, yearlyData };
    }

    // ── Main calculate ─────────────────────────────────────────────────
    function calculate() {
        const P        = parse(el('loan_amt').value);
        const annRate  = parseFloat(el('emi_rate').value) || 0;
        const tenureYr = parseInt(el('tenure').value) || 0;
        const annualPp = parse(el('annual_pp').value);

        if (!P || !annRate || !tenureYr) return;

        // Original
        const orig = simulateOrig(P, annRate, tenureYr);
        set('orig_emi',      fmt(orig.emi));
        set('orig_interest', fmt(orig.totalInterest));
        set('sum_orig_emi',  fmt(orig.emi));
        set('sum_orig_int',  fmt(orig.totalInterest));

        // Modified: saved prepayments + live preview from the form
        const allPp = buildPpList();

        if (allPp.length === 0 && annualPp === 0) {
            set('sum_new_emi',  '—');
            set('new_emi',      '—');
            set('sum_new_int',  fmt(orig.totalInterest));
            set('sum_saved',    '₹0');
            set('sum_time',     '—');
            updateSavingsBars(orig, 0, 0);
            if (amortOpen) buildAmortTable(orig, orig);
            return;
        }

        const mod = simulate(P, annRate, orig.totalMonths, orig.emi, allPp, annualPp, annualMode);

        // Update summary
        set('sum_orig_emi',  fmt(orig.emi));
        set('sum_orig_int',  fmt(orig.totalInterest));
        set('sum_new_int',   fmt(mod.totalInterest));

        const saved = orig.totalInterest - mod.totalInterest;
        set('sum_saved', '₹' + fmt(Math.max(0, saved)));

        const monthsSaved = orig.totalMonths - mod.totalMonths;
        set('sum_time', monthsSaved > 0 ? fmtMonths(monthsSaved) : '—');
        set('sum_new_emi', fmt(mod.finalEmi));
        set('new_emi',     fmt(mod.finalEmi));
        const emiChanged = Math.abs(mod.finalEmi - orig.emi) > 0.5;
        el('sum_new_emi_label').textContent = emiChanged ? 'New EMI' : 'EMI (unchanged)';
        el('sum_new_emi_card').className = emiChanged ? 'sc sc-g' : 'sc sc-n';

        updateSavingsBars(orig, Math.max(0, saved), Math.max(0, monthsSaved));

        if (amortOpen) buildAmortTable(orig, mod);
    }

    // Savings bar: purple (left) = interest saved, green (right) = time saved.
    // Each side fills from the centre as a share of its own original total
    // (interest saved / original interest, months saved / original months);
    // labels show absolute values.
    function updateSavingsBars(orig, intSaved, monthsSaved) {
        const cur = locale === 'en-IN' ? '₹' : '$';
        const pct = (part, whole) => whole > 0 ? Math.min(100, Math.max(0, part / whole * 100)) : 0;

        el('int_bar_sav').style.width  = pct(intSaved, orig.totalInterest) + '%';
        el('time_bar_sav').style.width = pct(monthsSaved, orig.totalMonths) + '%';
        set('lbl_int_sav',  cur + fmt(intSaved));
        set('lbl_time_sav', fmtMonths(monthsSaved));
    }

    // Saved prepayments plus the live preview from the form (not yet saved)
    function buildPpList() {
        const list = [...prepayments];
        const amt = parse(el('pp_amt').value);
        if (amt > 0) list.push({ month: parseInt(el('pp_month').value) || 1, amount: amt, mode });
        return list;
    }

    // ── Amortisation ───────────────────────────────────────────────────
    function toggleAmort() {
        amortOpen = !amortOpen;
        el('amort-wrapper').style.display = amortOpen ? 'block' : 'none';
        el('amort-icon').style.transform = amortOpen ? 'rotate(180deg)' : '';
        if (amortOpen) {
            const P       = parse(el('loan_amt').value);
            const annRate = parseFloat(el('emi_rate').value) || 0;
            const tenureYr = parseInt(el('tenure').value) || 0;
            const annualPp = parse(el('annual_pp').value);
            if (!P || !annRate || !tenureYr) return;
            const orig = simulateOrig(P, annRate, tenureYr);
            const mod = simulate(P, annRate, orig.totalMonths, orig.emi, buildPpList(), annualPp, annualMode);
            buildAmortTable(orig, mod);
        }
    }
    window.toggleAmort = toggleAmort;
    toggleAmort();

    function buildAmortTable(orig, mod) {
        const isDark   = document.documentElement.getAttribute('data-theme') !== 'light';
        const textClr  = isDark ? '#f1f5f9' : '#17132e';
        const mutedClr = isDark ? '#94a3b8' : '#5f5b78';
        const gridClr  = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(30,27,75,0.06)';

        // Build lookup for mod by year
        const modByYear = {};
        mod.yearlyData.forEach(d => { modByYear[d.year] = d; });

        // Chart data from orig years
        const chartLabels = [], origBal = [], modBal = [], intSavedCum = [];
        let cumSaved = 0;
        // Principal paid in a year = balance drop over that year (includes prepayments)
        let prevOrigBal = parse(el('loan_amt').value), prevModBal = prevOrigBal;

        let html = '<table class="at"><thead><tr>';
        html += '<th>Year</th><th>Orig Balance</th><th>New Balance</th>';
        html += '<th>Orig Principal Paid</th><th>New Principal Paid</th>';
        html += '<th>Orig Interest</th><th>New Interest</th><th>Saved</th></tr></thead><tbody>';

        orig.yearlyData.forEach(d => {
            const m = modByYear[d.year] || { endBal: 0, annInterest: 0 };
            const saved = d.annInterest - m.annInterest;
            cumSaved += saved;
            const origPrin = Math.max(0, prevOrigBal - d.endBal);
            const modPrin  = Math.max(0, prevModBal - m.endBal);
            prevOrigBal = d.endBal;
            prevModBal  = m.endBal;
            chartLabels.push('Yr ' + d.year);
            origBal.push(Math.round(d.endBal));
            modBal.push(Math.round(m.endBal));
            intSavedCum.push(Math.round(cumSaved));
            html += `<tr>
                <td>${d.year}</td>
                <td>${fmt(d.endBal)}</td>
                <td>${fmt(m.endBal)}</td>
                <td>${fmt(origPrin)}</td>
                <td>${fmt(modPrin)}</td>
                <td>${fmt(d.annInterest)}</td>
                <td>${fmt(m.annInterest)}</td>
                <td class="saved">+${fmt(Math.max(0, saved))}</td>
            </tr>`;
        });
        html += '</tbody></table>';
        el('div_amortisation').innerHTML = html;

        const cur = locale === 'en-IN' ? '₹' : '$';
        const fmtShort = v => {
            if (v >= 1e7) return cur + (v / 1e7).toFixed(1) + 'Cr';
            if (v >= 1e5) return cur + (v / 1e5).toFixed(1) + 'L';
            if (v >= 1e3) return cur + (v / 1e3).toFixed(0) + 'K';
            return cur + v;
        };

        if (chartAmort) { chartAmort.destroy(); chartAmort = null; }
        chartAmort = new Chart(el('amort_chart'), {
            type: 'line',
            data: {
                labels: chartLabels,
                datasets: [
                    {
                        label: 'Original Balance',
                        data: origBal,
                        borderColor: '#dc2626',
                        backgroundColor: 'rgba(220,38,38,0.07)',
                        fill: true, tension: 0.4, pointRadius: 3, borderWidth: 2
                    },
                    {
                        label: 'Modified Balance',
                        data: modBal,
                        borderColor: '#7c3aed',
                        backgroundColor: 'rgba(124,58,237,0.07)',
                        fill: true, tension: 0.4, pointRadius: 3, borderWidth: 2
                    },
                    {
                        label: 'Cumulative Interest Saved',
                        data: intSavedCum,
                        borderColor: '#10b981',
                        backgroundColor: 'transparent',
                        fill: false, tension: 0.4, pointRadius: 3, borderWidth: 2, borderDash: [5, 3]
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                animation: { duration: 400 },
                plugins: {
                    legend: {
                        labels: { color: textClr, font: { size: 11, weight: '600' }, boxWidth: 12, padding: 12 }
                    },
                    tooltip: {
                        callbacks: { label: ctx => '  ' + ctx.dataset.label + ': ' + fmt(ctx.parsed.y) }
                    }
                },
                scales: {
                    x: { ticks: { color: mutedClr, font: { size: 11 } }, grid: { color: gridClr } },
                    y: { ticks: { color: mutedClr, font: { size: 11 }, callback: fmtShort }, grid: { color: gridClr } }
                }
            }
        });
    }

    // ── Prepayment list ────────────────────────────────────────────────
    function renderPpList() {
        const list = el('pp-list');
        if (prepayments.length === 0) {
            list.innerHTML = '<div style="font-size:0.78rem;color:var(--muted);padding:4px 0;">No saved prepayments yet — add one below.</div>';
            return;
        }
        list.innerHTML = prepayments.map((p, i) => `
            <div class="pp-item">
                <div class="pp-item-info">
                    <span class="pp-tag">Month ${p.month} (Yr ${Math.ceil(p.month/12)})</span>
                    <input class="pp-amt-edit" type="text" inputmode="numeric" data-idx="${i}" value="${fmt(p.amount)}" aria-label="Prepayment amount">

                    <span class="pp-mode pp-mode-${p.mode}">${p.mode === 'emi' ? 'Reduce EMI' : 'Reduce Tenure'}</span>
                </div>
                <button class="pp-del" onclick="removePrepayment(${i})">✕</button>
            </div>
        `).join('');
    }

    // Inline edit of a saved prepayment's amount (no re-render, so focus is kept)
    el('pp-list').addEventListener('input', e => {
        if (!e.target.classList.contains('pp-amt-edit')) return;
        const p = prepayments[+e.target.dataset.idx];
        if (!p) return;
        p.amount = parse(e.target.value);
        calculate();
    });
    // On blur, drop invalid (0) amounts back to a sane value and normalise display
    el('pp-list').addEventListener('focusout', e => {
        if (!e.target.classList.contains('pp-amt-edit')) return;
        const p = prepayments[+e.target.dataset.idx];
        if (!p) return;
        if (p.amount <= 0) { p.amount = 1; calculate(); }
        e.target.value = fmt(p.amount);
    });

    function addPrepayment() {
        if (prepayments.length >= 5) return;
        const amt   = parse(el('pp_amt').value);
        const month = parseInt(el('pp_month').value) || 1;
        if (amt <= 0) return;
        prepayments.push({ month, amount: amt, mode });
        prepayments.sort((a, b) => a.month - b.month);
        renderPpList();
        calculate();
    }
    window.addPrepayment = addPrepayment;

    function removePrepayment(i) {
        prepayments.splice(i, 1);
        renderPpList();
        calculate();
    }
    window.removePrepayment = removePrepayment;

    // ── Month label ────────────────────────────────────────────────────
    function updateMonthLabel() {
        const m = parseInt(el('pp_month').value) || 1;
        const y = Math.ceil(m / 12);
        set('pp_month_lbl', `After Month ${m} (Year ${y})`);
        // Also clamp to tenure
        const maxM = (parseInt(el('tenure').value) || 30) * 12;
        const slider = el('slider_pp_month');
        slider.max = maxM;
    }

    // ── Slider ↔ input sync ────────────────────────────────────────────
    function linkSlider(inputId, sliderId, afterCb) {
        el(inputId).addEventListener('input', () => {
            el(sliderId).value = el(inputId).value;
            if (afterCb) afterCb();
            calculate();
        });
        el(sliderId).addEventListener('input', () => {
            el(inputId).value = el(sliderId).value;
            if (afterCb) afterCb();
            calculate();
        });
    }
    linkSlider('emi_rate',  'slider_emi_rate');
    linkSlider('tenure',    'slider_tenure', () => {
        const maxM = (parseInt(el('tenure').value) || 30) * 12;
        el('slider_pp_month').max = maxM;
        updateMonthLabel();
    });
    linkSlider('pp_month',  'slider_pp_month', updateMonthLabel);

    // Loan amount (formatted text)
    el('loan_amt').addEventListener('input', () => {
        el('slider_loan_amt').value = parse(el('loan_amt').value);
        calculate();
    });
    el('loan_amt').addEventListener('blur', () => {
        el('loan_amt').value = fmt(parse(el('loan_amt').value));
    });
    el('slider_loan_amt').addEventListener('input', () => {
        el('loan_amt').value = fmt(parse(el('slider_loan_amt').value));
        calculate();
    });
    el('slider_loan_amt').addEventListener('change', () => {
        const s = el('slider_loan_amt');
        const base = PROFILES[locale].loan;
        const max = +s.getAttribute('max');
        const min = +s.getAttribute('min');
        const step = +s.getAttribute('step');
        if (+s.value >= max) {
            s.setAttribute('max', max * 2);
            s.setAttribute('min', max);
            s.setAttribute('step', step * 2);
        } else if (+s.value <= min && min > base.min) {
            if (min <= base.max) {
                // back to the base range
                s.setAttribute('max', base.max);
                s.setAttribute('min', base.min);
                s.setAttribute('step', base.step);
            } else {
                s.setAttribute('max', min);
                s.setAttribute('min', Math.floor(min / 2));
                s.setAttribute('step', Math.max(base.step, Math.floor(step / 2)));
            }
        }
    });

    // Prepayment amount (formatted text)
    el('pp_amt').addEventListener('input', () => {
        el('slider_pp_amt').value = parse(el('pp_amt').value);
        calculate();
    });
    el('pp_amt').addEventListener('blur', () => {
        el('pp_amt').value = fmt(parse(el('pp_amt').value));
    });
    el('slider_pp_amt').addEventListener('input', () => {
        el('pp_amt').value = fmt(parse(el('slider_pp_amt').value));
        calculate();
    });

    // Annual prepayment (formatted text)
    el('annual_pp').addEventListener('input', () => { calculate(); });
    el('annual_pp').addEventListener('blur', () => {
        el('annual_pp').value = fmt(parse(el('annual_pp').value));
    });

    // ── Mode toggle ────────────────────────────────────────────────────
    function setMode(m) {
        mode = m;
        el('btn_tenure').classList.toggle('on', m === 'tenure');
        el('btn_emi').classList.toggle('on', m === 'emi');
        calculate();
    }
    window.setMode = setMode;

    function setAnnualMode(m) {
        annualMode = m;
        el('btn_ann_tenure').classList.toggle('on', m === 'tenure');
        el('btn_ann_emi').classList.toggle('on', m === 'emi');
        calculate();
    }
    window.setAnnualMode = setAnnualMode;

    // ── Locale toggle ──────────────────────────────────────────────────
    function applyProfile(l) {
        const p = PROFILES[l];
        const s = el('slider_loan_amt');
        s.setAttribute('min', p.loan.min);
        s.setAttribute('max', p.loan.max);
        s.setAttribute('step', p.loan.step);
        s.value = p.loan.def;
        el('loan_amt').value = fmt(p.loan.def);

        const ps = el('slider_pp_amt');
        ps.setAttribute('max', p.pp.max);
        ps.setAttribute('step', p.pp.step);
        ps.value = p.pp.def;
        el('pp_amt').value = fmt(p.pp.def);
        el('annual_pp').value = '0';

        const rs = el('slider_emi_rate');
        rs.setAttribute('min', p.rate.sliderMin);
        rs.setAttribute('max', p.rate.sliderMax);
        rs.setAttribute('step', p.rate.sliderStep);
        rs.value = p.rate.def;
        el('emi_rate').value = p.rate.def;

        el('tenure').value = p.tenure;
        el('slider_tenure').value = p.tenure;
        el('pp_month').value = 12;
        el('slider_pp_month').value = 12;
        updateMonthLabel();

        // saved prepayments are raw amounts in the old currency — drop them
        prepayments = [];
        renderPpList();
    }

    function setLocale(l) {
        if (!PROFILES[l]) l = 'en-IN';
        const changed = l !== locale;
        locale = l;
        if (changed) applyProfile(l);
        const btn = el('locale-toggle');
        if (btn) btn.textContent = l === 'en-IN' ? '₹' : '$';
        setCookie('fp_locale', l, 365);
        document.querySelectorAll('[data-in][data-us]').forEach(n => {
            n.textContent = l === 'en-IN' ? n.dataset.in : n.dataset.us;
        });
        el('loan_amt').value  = fmt(parse(el('loan_amt').value));
        el('pp_amt').value    = fmt(parse(el('pp_amt').value));
        el('annual_pp').value = fmt(parse(el('annual_pp').value));
        document.querySelectorAll('.pp-amt-edit').forEach(inp => { inp.value = fmt(parse(inp.value)); });
        calculate();
    }
    window.setLocale   = setLocale;
    window.toggleLocale = () => setLocale(locale === 'en-IN' ? 'en-US' : 'en-IN');

    // ── Theme ──────────────────────────────────────────────────────────
    function applyTheme(t) {
        document.documentElement.setAttribute('data-theme', t);
        const icon = el('theme-toggle').querySelector('i');
        if (icon) icon.className = t === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
    }
    el('theme-toggle').addEventListener('click', () => {
        const cur  = document.documentElement.getAttribute('data-theme') || 'dark';
        const next = cur === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        setCookie('fp_theme', next, 365);
        if (amortOpen) {
            const P       = parse(el('loan_amt').value);
            const annRate = parseFloat(el('emi_rate').value) || 0;
            const tenureYr = parseInt(el('tenure').value) || 0;
            if (P && annRate && tenureYr) {
                const orig = simulateOrig(P, annRate, tenureYr);
                const mod = simulate(P, annRate, orig.totalMonths, orig.emi, buildPpList(), parse(el('annual_pp').value), annualMode);
                buildAmortTable(orig, mod);
            }
        }
    });

    // ── Init ───────────────────────────────────────────────────────────
    applyTheme(getCookie('fp_theme') || 'dark');
    const savedLocale = getCookie('fp_locale');
    if (savedLocale) setLocale(savedLocale);
    renderPpList();
    updateMonthLabel();
    calculate();

})();
