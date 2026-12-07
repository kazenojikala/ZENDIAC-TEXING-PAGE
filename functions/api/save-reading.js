// functions/api/save-reading.js
// Cloudflare Pages Function:
//   1) Records a "Completed Birth Chart" event in Klaviyo (triggering the Live "Birth Chart Crystal Guide" Flow)
//   2) Updates profile custom properties (sun_sign, moon_sign, rising_sign, primary_stone, chart_summary_url)
//   3) Subscribes the email to the "Astrology Signups" marketing list (KLAVIYO_LIST_ID) with consent = "SUBSCRIBED"
//
// Required Cloudflare Pages env var:
//   KLAVIYO_API_KEY  = Klaviyo Private API Key (pk_...)
// Recommended Cloudflare Pages env var (required for list subscription):
//   KLAVIYO_LIST_ID  = Klaviyo List ID for "Astrology Signups"
//                      (Find it in Klaviyo -> Audience -> Lists & segments -> Astrology Signups -> Settings -> List ID)
//                      NOTE: Also set "Astrology Signups" -> Settings -> Consent to "Single opt-in".

const KLAVIYO_REVISION = "2025-07-15";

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

function addProductUtm(url, contentTag) {
  const clean = String(url || "").trim().replace(/\?st=$/, "");
  if (!clean) return "";
  try {
    const u = new URL(clean);
    u.searchParams.set("utm_source", "klaviyo");
    u.searchParams.set("utm_medium", "email");
    u.searchParams.set("utm_campaign", "chart_crystal_guide");
    if (contentTag) u.searchParams.set("utm_content", contentTag);
    return u.toString();
  } catch {
    const sep = clean.includes("?") ? "&" : "?";
    return (
      clean +
      sep +
      "utm_source=klaviyo&utm_medium=email&utm_campaign=chart_crystal_guide" +
      (contentTag ? "&utm_content=" + encodeURIComponent(contentTag) : "")
    );
  }
}

function buildRevisitChartUrl(rawUrl) {
  const clean = String(rawUrl || "").trim() || "https://chart.zendiac.us/?start=basic";
  try {
    const u = new URL(clean);
    u.searchParams.set("read", "1");
    u.searchParams.set("utm_source", "klaviyo");
    u.searchParams.set("utm_medium", "email");
    return u.toString();
  } catch {
    const sep = clean.includes("?") ? "&" : "?";
    return clean + sep + "read=1&utm_source=klaviyo&utm_medium=email";
  }
}

export const onRequestOptions = () => cors(204, "");

export const onRequestPost = async ({ request, env }) => {
  let body;
  try {
    body = await request.json();
  } catch {
    return cors(400, JSON.stringify({ error: "bad json" }));
  }

  const email = String(body.email || "").trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return cors(400, JSON.stringify({ error: "invalid email" }));
  }

  const KEY = (env.KLAVIYO_API_KEY || "").trim();
  if (!KEY) {
    return cors(500, JSON.stringify({ error: "KLAVIYO_API_KEY not set" }));
  }

  const LIST_ID = (env.KLAVIYO_LIST_ID || "").trim();
  const name = String(body.name || "").trim();
  const firstName = name.split(/\s+/)[0] || "";
  const chartUrl = buildRevisitChartUrl(body.chart_summary_url || body.link || "");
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
    url: addProductUtm(s.url, "email_stone_" + (idx + 1)),
    cdn_image: String(s.cdn_image || "").trim(),
    reason: String(s.reason || "").trim(),
    quote: String(s.quote || "").trim(),
    quote_author: String(s.quote_author || "").trim()
  }));

  const s1 = stones[0] || {};
  const s2 = stones[1] || {};

  const primaryStone = String(body.primary_stone || s1.stone_name || "").trim();
  const primaryTitle = String(body.primary_product_title || s1.product_title || "").trim();
  const primaryPrice = String(body.primary_product_price || s1.price_formatted || "").trim();
  const primaryImage = String(body.primary_product_image || s1.cdn_image || "").trim();
  const primaryUrl = body.primary_product_url
    ? addProductUtm(body.primary_product_url, "primary_stone")
    : (s1.url || "");

  const secondaryStone = String(body.secondary_stone || s2.stone_name || "").trim();
  const secondaryTitle = String(body.secondary_product_title || s2.product_title || "").trim();
  const secondaryPrice = String(body.secondary_product_price || s2.price_formatted || "").trim();
  const secondaryImage = String(body.secondary_product_image || s2.cdn_image || "").trim();
  const secondaryUrl = body.secondary_product_url
    ? addProductUtm(body.secondary_product_url, "secondary_stone")
    : (s2.url || "");

  const historicalNote = String(body.historical_note || body.primary_stone_quote || s1.quote || "").trim();
  const primaryAuthor = String(body.primary_stone_author || s1.quote_author || "").trim();

  const pairSub = Number(body.pair_subtotal) || ((s1.price || 0) + (s2.price || 0));
  const pairDisc = Number(body.pair_discounted_total) || (stones.length >= 2 ? Math.round(pairSub * 90) / 100 : pairSub);
  const pairSave = Math.max(0, Math.round((pairSub - pairDisc) * 100) / 100);

  const pairParam = [rawStones[0], rawStones[1]]
    .filter((x) => x && x.product_id && x.variant_id)
    .map((x) => `${x.product_id}:${x.variant_id}`)
    .join(",");
  const pairUrl = primaryUrl
    ? primaryUrl + (pairParam ? "&znd_pair=" + encodeURIComponent(pairParam) : "")
    : "https://www.zendiac.us/?utm_source=klaviyo&utm_medium=email&utm_campaign=chart_crystal_guide&utm_content=pair_cta";

  const H = {
    Authorization: "Klaviyo-API-Key " + KEY,
    revision: KLAVIYO_REVISION,
    "Content-Type": "application/json",
    Accept: "application/json"
  };

  const profileProps = {
    sun_sign: sunSign,
    moon_sign: moonSign,
    rising_sign: risingSign,
    primary_stone: primaryStone,
    chart_summary_url: chartUrl
  };

  const eventBody = {
    data: {
      type: "event",
      attributes: {
        properties: {
          source: "ZENDIAC Birth Chart",
          lead_source: String(body.source || "soft_gate").trim(),
          chart_summary_url: chartUrl,
          reading_link: chartUrl,
          sun_sign: sunSign,
          moon_sign: moonSign,
          rising_sign: risingSign,
          primary_stone: primaryStone,
          primary_product_title: primaryTitle,
          primary_product_price: primaryPrice,
          primary_product_image: primaryImage,
          primary_product_url: primaryUrl,
          primary_stone_quote: historicalNote,
          primary_stone_author: primaryAuthor,
          historical_note: historicalNote,
          secondary_stone: secondaryStone,
          secondary_product_title: secondaryTitle,
          secondary_product_price: secondaryPrice,
          secondary_product_image: secondaryImage,
          secondary_product_url: secondaryUrl,
          recommended_stones: stones,
          stone_1_name: s1.stone_name || primaryStone,
          stone_1_title: s1.product_title || primaryTitle,
          stone_1_price: s1.price_formatted || primaryPrice,
          stone_1_url: s1.url || primaryUrl,
          stone_1_image: s1.cdn_image || primaryImage,
          stone_1_reason: s1.reason || "",
          stone_1_quote: s1.quote || historicalNote,
          stone_1_author: s1.quote_author || primaryAuthor,
          stone_2_name: s2.stone_name || secondaryStone,
          stone_2_title: s2.product_title || secondaryTitle,
          stone_2_price: s2.price_formatted || secondaryPrice,
          stone_2_url: s2.url || secondaryUrl,
          stone_2_image: s2.cdn_image || secondaryImage,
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
              properties: profileProps
            }
          }
        }
      }
    }
  };

  // 1) Fire "Completed Birth Chart" event + update profile attributes (triggers Flow immediately)
  const eventPromise = (async () => {
    try {
      const r = await fetch("https://a.klaviyo.com/api/events/", {
        method: "POST",
        headers: H,
        body: JSON.stringify(eventBody)
      });
      if (r.ok) return { ok: true, err: "" };
      return { ok: false, err: await r.text().catch(() => "HTTP " + r.status) };
    } catch (e) {
      return { ok: false, err: String(e) };
    }
  })();

  // 2) Subscribe profile to "Astrology Signups" list with SUBSCRIBED marketing consent
  const subPromise = (async () => {
    if (!LIST_ID) return { ok: null, err: "KLAVIYO_LIST_ID not set" };
    const subBody = {
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          custom_source: "ZENDIAC Birth Chart",
          historical_import: false,
          profiles: {
            data: [
              {
                type: "profile",
                attributes: {
                  email: email,
                  subscriptions: {
                    email: {
                      marketing: {
                        consent: "SUBSCRIBED"
                      }
                    }
                  }
                }
              }
            ]
          }
        },
        relationships: {
          list: {
            data: {
              type: "list",
              id: LIST_ID
            }
          }
        }
      }
    };
    try {
      const r2 = await fetch("https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs/", {
        method: "POST",
        headers: H,
        body: JSON.stringify(subBody)
      });
      if (r2.ok) return { ok: true, err: "" };
      return { ok: false, err: await r2.text().catch(() => "HTTP " + r2.status) };
    } catch (e) {
      return { ok: false, err: String(e) };
    }
  })();

  const [evRes, subRes] = await Promise.all([eventPromise, subPromise]);

  // Non-fatal subscription warning must not block a successful chart save response
  if (evRes.ok || subRes.ok) {
    return cors(
      200,
      JSON.stringify({
        ok: true,
        event: evRes.ok,
        subscribed: subRes.ok,
        list_configured: Boolean(LIST_ID)
      })
    );
  }

  return cors(
    502,
    JSON.stringify({
      ok: false,
      event_error: evRes.err,
      sub_error: subRes.err
    })
  );
};
