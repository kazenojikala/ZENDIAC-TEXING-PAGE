// functions/api/save-reading.js
// Cloudflare Pages Function: saves a birth chart reading to Klaviyo as a "Completed Birth Chart" event
// (with Big Three placements + matched crystal jewelry SKUs) and optionally subscribes to KLAVIYO_LIST_ID.
//
// Required env var:
//   KLAVIYO_API_KEY  = Klaviyo Private API Key (pk_...)
// Optional env var:
//   KLAVIYO_LIST_ID  = Klaviyo marketing list ID

function cors(status, body) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS"
    }
  });
}

function addUtm(url, contentTag) {
  const clean = String(url || "").trim().replace(/\?st=$/, "");
  if (!clean) return "";
  const sep = clean.includes("?") ? "&" : "?";
  return (
    clean +
    sep +
    "utm_source=klaviyo&utm_medium=email&utm_campaign=birth_chart_flow&utm_content=" +
    encodeURIComponent(contentTag || "crystal_card")
  );
}

export const onRequestOptions = () => cors(204, "");

export const onRequestPost = async ({ request, env }) => {
  let body;
  try {
    body = await request.json();
  } catch {
    return cors(400, JSON.stringify({ error: "bad json" }));
  }

  const email = String(body.email || "").trim();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return cors(400, JSON.stringify({ error: "invalid email" }));
  }

  const KEY = env.KLAVIYO_API_KEY;
  if (!KEY) {
    return cors(500, JSON.stringify({ error: "KLAVIYO_API_KEY not set" }));
  }

  const name = String(body.name || "").trim();
  const firstName = name.split(/\s+/)[0] || "";
  const chartUrl = String(body.chart_summary_url || body.link || "").trim();
  const sunSign = String(body.sun_sign || "").trim();
  const moonSign = String(body.moon_sign || "").trim();
  const risingSign = String(body.rising_sign || "").trim();

  const rawStones = Array.isArray(body.recommended_stones) ? body.recommended_stones.slice(0, 3) : [];
  const stones = rawStones.map((s, idx) => ({
    role: String(s.role || "").trim(),
    stone_name: String(s.stone_name || "").trim(),
    product_title: String(s.product_title || "").trim(),
    category: String(s.category || "").trim(),
    price: Number(s.price) || 0,
    price_formatted: s.price ? "$" + Number(s.price).toFixed(2) : "",
    url: addUtm(s.url, "email_stone_" + (idx + 1)),
    cdn_image: String(s.cdn_image || "").trim(),
    reason: String(s.reason || "").trim(),
    quote: String(s.quote || "").trim(),
    quote_author: String(s.quote_author || "").trim()
  }));

  const s1 = stones[0] || {};
  const s2 = stones[1] || {};
  const pairSub = Number(body.pair_subtotal) || ((s1.price || 0) + (s2.price || 0));
  const pairDisc = Number(body.pair_discounted_total) || (stones.length >= 2 ? Math.round(pairSub * 90) / 100 : pairSub);
  const pairSave = Math.max(0, Math.round((pairSub - pairDisc) * 100) / 100);

  const pairParam = [rawStones[0], rawStones[1]]
    .filter((x) => x && x.product_id && x.variant_id)
    .map((x) => `${x.product_id}:${x.variant_id}`)
    .join(",");
  const pairUrl = s1.url
    ? s1.url + (pairParam ? "&znd_pair=" + encodeURIComponent(pairParam) : "")
    : "https://www.zendiac.us/?utm_source=klaviyo&utm_medium=email&utm_campaign=birth_chart_flow&utm_content=pair_cta";

  const H = {
    Authorization: "Klaviyo-API-Key " + KEY,
    revision: "2024-10-15",
    "Content-Type": "application/json",
    Accept: "application/json"
  };

  const eventBody = {
    data: {
      type: "event",
      attributes: {
        properties: {
          source: "ZENDIAC Birth Chart",
          chart_summary_url: chartUrl,
          reading_link: chartUrl,
          sun_sign: sunSign,
          moon_sign: moonSign,
          rising_sign: risingSign,
          primary_stone: String(body.primary_stone || s1.stone_name || "").trim(),
          primary_stone_quote: String(body.primary_stone_quote || s1.quote || "").trim(),
          primary_stone_author: String(body.primary_stone_author || s1.quote_author || "").trim(),
          secondary_stone: String(body.secondary_stone || s2.stone_name || "").trim(),
          recommended_stones: stones,
          stone_1_name: s1.stone_name || "",
          stone_1_title: s1.product_title || "",
          stone_1_price: s1.price_formatted || "",
          stone_1_url: s1.url || "",
          stone_1_image: s1.cdn_image || "",
          stone_1_reason: s1.reason || "",
          stone_1_quote: s1.quote || "",
          stone_1_author: s1.quote_author || "",
          stone_2_name: s2.stone_name || "",
          stone_2_title: s2.product_title || "",
          stone_2_price: s2.price_formatted || "",
          stone_2_url: s2.url || "",
          stone_2_image: s2.cdn_image || "",
          stone_2_reason: s2.reason || "",
          stone_2_quote: s2.quote || "",
          stone_2_author: s2.quote_author || "",
          pair_subtotal: "$" + pairSub.toFixed(2),
          pair_discounted_total: "$" + pairDisc.toFixed(2),
          pair_savings: "$" + pairSave.toFixed(2),
          pair_checkout_url: pairUrl
        },
        metric: {
          data: {
            type: "metric",
            attributes: { name: "Completed Birth Chart" }
          }
        },
        profile: {
          data: {
            type: "profile",
            attributes: {
              email: email,
              first_name: firstName,
              properties: {
                sun_sign: sunSign,
                moon_sign: moonSign,
                rising_sign: risingSign,
                primary_stone: String(body.primary_stone || s1.stone_name || "").trim(),
                chart_summary_url: chartUrl
              }
            }
          }
        }
      }
    }
  };

  let evOk = false;
  let evErr = "";
  try {
    const r = await fetch("https://a.klaviyo.com/api/events/", {
      method: "POST",
      headers: H,
      body: JSON.stringify(eventBody)
    });
    evOk = r.ok;
    if (!r.ok) evErr = await r.text().catch(() => "");
  } catch (e) {
    evErr = String(e);
  }

  let subOk = null;
  let subErr = "";
  if (env.KLAVIYO_LIST_ID) {
    const subBody = {
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          profiles: {
            data: [
              {
                type: "profile",
                attributes: {
                  email: email,
                  subscriptions: {
                    email: { marketing: { consent: "SUBSCRIBED" } }
                  }
                }
              }
            ]
          }
        },
        relationships: {
          list: { data: { type: "list", id: env.KLAVIYO_LIST_ID } }
        }
      }
    };
    try {
      const r2 = await fetch("https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs/", {
        method: "POST",
        headers: H,
        body: JSON.stringify(subBody)
      });
      subOk = r2.ok;
      if (!r2.ok) subErr = await r2.text().catch(() => "");
    } catch (e) {
      subErr = String(e);
      subOk = false;
    }
  }

  if (evOk || subOk) {
    return cors(200, JSON.stringify({ ok: true, event: evOk, subscribed: subOk }));
  }
  return cors(502, JSON.stringify({ ok: false, event_error: evErr, sub_error: subErr }));
};
