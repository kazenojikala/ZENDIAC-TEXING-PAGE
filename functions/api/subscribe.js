// functions/api/subscribe.js
// Fallback email capture (used on chart error state) -> Klaviyo event + Astrology Signups subscription.
// Required env var:
//   KLAVIYO_API_KEY  = Klaviyo Private API Key (pk_...)
// Recommended env var:
//   KLAVIYO_LIST_ID  = Klaviyo List ID for "Astrology Signups" (set to Single opt-in in Klaviyo Settings)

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

function buildRevisitLink(rawUrl) {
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
  const link = buildRevisitLink(body.link || "");
  const name = String(body.name || "").trim();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return cors(400, JSON.stringify({ error: "invalid email" }));
  }

  const KEY = (env.KLAVIYO_API_KEY || "").trim();
  if (!KEY) return cors(500, JSON.stringify({ error: "KLAVIYO_API_KEY not set" }));

  const LIST_ID = (env.KLAVIYO_LIST_ID || "").trim();
  const firstName = name.split(/\s+/)[0] || "";
  const H = {
    Authorization: "Klaviyo-API-Key " + KEY,
    revision: KLAVIYO_REVISION,
    "Content-Type": "application/json",
    Accept: "application/json"
  };

  const eventBody = {
    data: {
      type: "event",
      attributes: {
        properties: {
          reading_link: link,
          chart_summary_url: link,
          source: "ZENDIAC Astrology Reading"
        },
        metric: {
          data: { type: "metric", attributes: { name: "Requested Astrology Reading" } }
        },
        profile: {
          data: { type: "profile", attributes: { email: email, first_name: firstName } }
        }
      }
    }
  };

  const evPromise = (async () => {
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

  const subPromise = (async () => {
    if (!LIST_ID) return { ok: null, err: "KLAVIYO_LIST_ID not set" };
    const subBody = {
      data: {
        type: "profile-subscription-bulk-create-job",
        attributes: {
          custom_source: "ZENDIAC Birth Chart Error Fallback",
          historical_import: false,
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
          list: { data: { type: "list", id: LIST_ID } }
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

  const [evRes, subRes] = await Promise.all([evPromise, subPromise]);

  if (evRes.ok || subRes.ok) {
    return cors(200, JSON.stringify({ ok: true, event: evRes.ok, subscribed: subRes.ok, list_configured: Boolean(LIST_ID) }));
  }
  return cors(502, JSON.stringify({ ok: false, event_error: evRes.err, sub_error: subRes.err }));
};
