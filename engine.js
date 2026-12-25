/*
 * Win10XPinyin Full-Pinyin + Jianpin + Viterbi Sentence Engine
 * Zero external dependencies. Runs 100% offline in browser / PWA / WebView.
 */
(function () {
  "use strict";

  const USER_FREQ_KEY = "win10x_pinyin_user_freq_v1";

  class Win10XPinyinEngine {
    constructor(data) {
      this.syllableSet = new Set(data.syllables || []);
      this.rawDict = data.dict || {};
      this.rawJp = data.jp || {};
      this.cache = new Map();
      this.prefixSet = new Set();
      this.byInitial = new Map();
      this.userFreq = this._loadUserFreq();

      for (const s of this.syllableSet) {
        for (let i = 1; i <= s.length; i++) {
          this.prefixSet.add(s.slice(0, i));
        }
        const init = (s.startsWith("zh") || s.startsWith("ch") || s.startsWith("sh"))
          ? s.slice(0, 2)
          : s[0];
        if (!this.byInitial.has(init)) this.byInitial.set(init, []);
        this.byInitial.get(init).push(s);
        if (init.length === 2) {
          if (!this.byInitial.has(s[0])) this.byInitial.set(s[0], []);
          this.byInitial.get(s[0]).push(s);
        }
      }
    }

    _loadUserFreq() {
      try {
        if (typeof localStorage !== "undefined") {
          const s = localStorage.getItem(USER_FREQ_KEY);
          if (s) return JSON.parse(s);
        }
      } catch (_) {}
      return {};
    }

    recordSelection(pinyinKey, word) {
      if (!pinyinKey || !word) return;
      const k = pinyinKey + "\t" + word;
      this.userFreq[k] = (this.userFreq[k] || 0) + 1;
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(USER_FREQ_KEY, JSON.stringify(this.userFreq));
        }
      } catch (_) {}
    }

    normalizeSyllable(s) {
      if (this.syllableSet.has(s)) return s;
      // Handle ü / v / ue variants (nue -> nve, lue -> lve, nv -> nv/nu, qv -> qu)
      if ((s === "nue" || s === "lue")) {
        const alt = s[0] + "ve";
        if (this.syllableSet.has(alt)) return alt;
      }
      if (/^[jqxy]v/.test(s)) {
        const alt = s[0] + "u" + s.slice(2);
        if (this.syllableSet.has(alt)) return alt;
      }
      return null;
    }

    lookupKey(key) {
      if (this.cache.has(key)) return this.cache.get(key);
      const raw = this.rawDict[key];
      if (!raw) {
        this.cache.set(key, null);
        return null;
      }
      const rows = raw.split("\n");
      const list = [];
      for (let i = 0; i < rows.length; i++) {
        const tab = rows[i].indexOf("\t");
        if (tab === -1) continue;
        const w = rows[i].slice(0, tab);
        const wt = parseInt(rows[i].slice(tab + 1), 10) || 1;
        list.push({ word: w, weight: wt });
      }
      this.cache.set(key, list);
      return list;
    }

    getCandidatesForKey(key) {
      const base = this.lookupKey(key);
      if (!base) return [];
      return base
        .map((item) => {
          const boost = this.userFreq[key + "\t" + item.word] || 0;
          return {
            word: item.word,
            weight: item.weight,
            boost: boost,
          };
        })
        .sort((a, b) => (b.boost - a.boost) || (b.weight - a.weight));
    }

    /**
     * Segments continuous lowercase pinyin string (with optional apostrophes)
     * into an array of tokens: { text, rawLen, valid }
     */
    segment(rawInput) {
      const tokens = [];
      let i = 0;
      const n = rawInput.length;

      while (i < n) {
        if (rawInput[i] === "'") {
          i++;
          continue;
        }

        // Longest valid Mandarin syllable match (max 6 letters, e.g. zhuang/chuang/shuang)
        // Use 1-step lookahead ambiguity resolution (e.g. "fangan" -> "fang'an" vs "fan'gan", "xian" / "nihao")
        let matched = null;
        let matchedLen = 0;
        const maxLen = Math.min(6, n - i);

        const candidatesAtPos = [];
        for (let len = maxLen; len >= 1; len--) {
          const sub = rawInput.slice(i, i + len);
          if (sub.indexOf("'") !== -1) continue;
          const norm = this.normalizeSyllable(sub);
          if (norm) {
            candidatesAtPos.push({ norm, len });
          }
        }

        if (candidatesAtPos.length > 0) {
          if (candidatesAtPos.length === 1 || i + candidatesAtPos[0].len >= n) {
            matched = candidatesAtPos[0].norm;
            matchedLen = candidatesAtPos[0].len;
          } else {
            // Check lookahead: avoid eating the sole consonant needed by a following vowel
            // e.g. "tiananmen": "tian" + "an" (valid!) vs "fangan": "fang"+"an" (both valid, prefer known 2-syllable dict key!)
            let bestChoice = candidatesAtPos[0];
            let bestScore = -1e9;
            for (const cand of candidatesAtPos) {
              const nextPos = i + cand.len;
              if (nextPos < n && rawInput[nextPos] === "'") {
                bestChoice = cand;
                break;
              }
              let nextMax = 0;
              let nextNorm = null;
              for (let nl = Math.min(6, n - nextPos); nl >= 1; nl--) {
                const nsub = rawInput.slice(nextPos, nextPos + nl);
                if (nsub.indexOf("'") !== -1) continue;
                const nn = this.normalizeSyllable(nsub);
                if (nn) {
                  nextMax = nl;
                  nextNorm = nn;
                  break;
                }
              }
              let sc = cand.len * 10 + nextMax * 10;
              if (nextNorm) {
                const pairKey = cand.norm + "'" + nextNorm;
                const pairList = this.lookupKey(pairKey);
                if (pairList && pairList.length > 0) {
                  sc += 25 + Math.log10(pairList[0].weight + 1);
                }
              } else if (nextPos < n) {
                // Next char might be a partial prefix being typed at the end
                const rem = rawInput.slice(nextPos);
                if (rem.indexOf("'") === -1 && this.prefixSet.has(rem)) {
                  sc += rem.length * 8;
                } else {
                  sc -= 30;
                }
              }
              if (sc > bestScore) {
                bestScore = sc;
                bestChoice = cand;
              }
            }
            matched = bestChoice.norm;
            matchedLen = bestChoice.len;
          }
        }

        if (matched) {
          let consumed = matchedLen;
          if (i + consumed < n && rawInput[i + consumed] === "'") {
            consumed++;
          }
          tokens.push({ syll: matched, raw: rawInput.slice(i, i + matchedLen), consumed, complete: true });
          i += consumed;
        } else {
          // Trailing partial prefix or initial consonant abbreviation (e.g. "zh", "sh", "n", "w")
          let step = 1;
          if (i + 1 < n && (rawInput.slice(i, i + 2) === "zh" || rawInput.slice(i, i + 2) === "ch" || rawInput.slice(i, i + 2) === "sh")) {
            step = 2;
          } else {
            // Take longest valid syllable prefix
            for (let pl = Math.min(5, n - i); pl >= 1; pl--) {
              const psub = rawInput.slice(i, i + pl);
              if (psub.indexOf("'") === -1 && this.prefixSet.has(psub)) {
                step = pl;
                break;
              }
            }
          }
          const rawSub = rawInput.slice(i, i + step);
          let consumed = step;
          if (i + consumed < n && rawInput[i + consumed] === "'") consumed++;
          tokens.push({ syll: rawSub, raw: rawSub, consumed, complete: false });
          i += consumed;
        }
      }
      return tokens;
    }

    /**
     * Given raw pinyin buffer (e.g. "nihaoshijie" or "nhsj"), returns:
     * {
     *   preedit: "ni'hao'shi'jie",
     *   candidates: [{ text: "你好世界", consumeRaw: 11, key: "..." }, ...]
     * }
     */
    query(rawInput) {
      if (!rawInput) return { preedit: "", candidates: [] };
      const clean = rawInput.toLowerCase();
      const tokens = this.segment(clean);
      if (tokens.length === 0) return { preedit: clean, candidates: [] };

      const preedit = tokens.map((t) => t.raw).join("'");
      const totalRawLen = clean.length;
      const m = tokens.length;

      const results = [];
      const seen = new Set();
      const addCand = (text, consumeTokens, keyHint) => {
        if (!text || seen.has(text)) return;
        seen.add(text);
        let consumeRaw = 0;
        for (let k = 0; k < consumeTokens && k < m; k++) {
          consumeRaw += tokens[k].consumed;
        }
        results.push({
          text,
          consumeRaw: Math.min(consumeRaw, totalRawLen),
          key: keyHint || "",
        });
      };

      // 1. Exact full-span match if all tokens complete
      const allComplete = tokens.every((t) => t.complete);
      const allIncomplete = tokens.every((t) => !t.complete);
      const noApostrophe = clean.replace(/'/g, "");

      if (allComplete && m >= 1) {
        const fullKey = tokens.map((t) => t.syll).join("'");
        const exactFull = this.getCandidatesForKey(fullKey);
        if (exactFull.length > 0 && m > 1) {
          addCand(exactFull[0].word, m, fullKey);
        }
      }

      // If user typed pure initial consonants (e.g. "nh", "nhsj"), prioritize real Jianpin words first!
      if (allIncomplete && this.rawJp[noApostrophe]) {
        for (const w of this.rawJp[noApostrophe].split(",")) {
          addCand(w, m, noApostrophe);
        }
      }

      // 2. Viterbi best full-sentence path across all m tokens!
      // Expand trailing incomplete prefix if needed
      if (m >= 2) {
        const dpScore = new Array(m + 1).fill(-1e12);
        const dpPrev = new Array(m + 1).fill(-1);
        const dpWord = new Array(m + 1).fill("");
        dpScore[0] = 0;
        const SEG_PENALTY = 14.0;

        for (let start = 0; start < m; start++) {
          if (dpScore[start] <= -1e11) continue;
          const maxSpan = Math.min(6, m - start);
          for (let span = 1; span <= maxSpan; span++) {
            const slice = tokens.slice(start, start + span);
            if (slice.every((t) => t.complete)) {
              const key = slice.map((t) => t.syll).join("'");
              const cands = this.getCandidatesForKey(key);
              if (cands.length > 0) {
                const top = cands[0];
                const mult = span === 1 ? 1.0 : 2.5;
                const edgeScore =
                  span * 22.0 +
                  Math.log10(top.weight + 1) * mult +
                  (top.boost > 0 ? 10.0 : 0) -
                  SEG_PENALTY;
                if (dpScore[start] + edgeScore > dpScore[start + span]) {
                  dpScore[start + span] = dpScore[start] + edgeScore;
                  dpPrev[start + span] = start;
                  dpWord[start + span] = top.word;
                }
              }
            } else if (span === 1 && !slice[0].complete) {
              // Incomplete syllable prefix at end or middle (e.g. "sh" -> expand highest-weight single char starting with "sh")
              const expanded = this._bestCharForPrefix(slice[0].syll);
              if (expanded) {
                const edgeScore = 16.0 + Math.log10(expanded.weight + 1) - SEG_PENALTY;
                if (dpScore[start] + edgeScore > dpScore[start + 1]) {
                  dpScore[start + 1] = dpScore[start] + edgeScore;
                  dpPrev[start + 1] = start;
                  dpWord[start + 1] = expanded.word;
                }
              }
            }
          }
        }

        if (dpScore[m] > -1e11) {
          const parts = [];
          let cur = m;
          while (cur > 0) {
            parts.push(dpWord[cur]);
            cur = dpPrev[cur];
          }
          parts.reverse();
          addCand(parts.join(""), m, preedit);
        }
      }

      // 3. Jianpin lookup (if not already added above)
      if (!allIncomplete && this.rawJp[noApostrophe]) {
        for (const w of this.rawJp[noApostrophe].split(",")) {
          addCand(w, m, noApostrophe);
        }
      }

      // 4. Multi-syllable prefix candidates from position 0 (longest down to 2 syllables, then 1 syllable)
      for (let span = Math.min(6, m); span >= 1; span--) {
        const slice = tokens.slice(0, span);
        if (slice.every((t) => t.complete)) {
          const key = slice.map((t) => t.syll).join("'");
          const cands = this.getCandidatesForKey(key);
          for (const c of cands) {
            addCand(c.word, span, key);
          }
        } else if (span === 1 && !slice[0].complete) {
          // Single incomplete prefix (e.g. user typed "zh" or "n")
          const prefCands = this._candidatesForPrefix(slice[0].syll, 25);
          for (const c of prefCands) {
            addCand(c.word, 1, slice[0].syll);
          }
        }
      }

      return { preedit, candidates: results };
    }

    _bestCharForPrefix(prefix) {
      const list = this._candidatesForPrefix(prefix, 1);
      return list.length > 0 ? list[0] : null;
    }

    _candidatesForPrefix(prefix, limit) {
      const items = [];
      for (const s of this.syllableSet) {
        if (s.startsWith(prefix)) {
          const cands = this.getCandidatesForKey(s);
          for (let i = 0; i < Math.min(cands.length, 8); i++) {
            items.push(cands[i]);
          }
        }
      }
      items.sort((a, b) => (b.boost - a.boost) || (b.weight - a.weight));
      const out = [];
      const seen = new Set();
      for (const it of items) {
        if (!seen.has(it.word)) {
          seen.add(it.word);
          out.push(it);
          if (out.length >= limit) break;
        }
      }
      return out;
    }
  }

  if (typeof window !== "undefined") {
    window.Win10XPinyinEngine = Win10XPinyinEngine;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.Win10XPinyinEngine = Win10XPinyinEngine;
  }
})();
