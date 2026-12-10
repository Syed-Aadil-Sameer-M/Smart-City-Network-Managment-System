import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Simulated IoT telemetry tick: pushes one reading per online device. Roughly 1 in 4
// readings for monitored devices breaches their threshold, exercising the anomaly
// -> incident -> work order pipeline.

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: devices, error } = await supabase
      .from("iot_devices")
      .select("id, device_code, device_type, metadata")
      .eq("status", "online");

    if (error) throw error;
    if (!devices?.length) {
      return new Response(JSON.stringify({ processed: 0, anomalies: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let anomalies = 0;
    const details: Array<{ device: string; value: number; anomaly: boolean; incident?: string }> = [];

    for (const dev of devices) {
      const meta = dev.metadata ?? {};
      const min = meta?.thresholds?.min != null ? Number(meta.thresholds.min) : null;
      const max = meta?.thresholds?.max != null ? Number(meta.thresholds.max) : null;

      let value: number;
      if (min != null && max != null) {
        const mid = (min + max) / 2;
        value = Math.round((mid + (Math.random() * (max - min) * 0.9 - (max - min) * 0.45)) * 10) / 10;
      } else if (max != null) {
        // bin-fill style: mostly below threshold, sometimes over
        value = Math.random() < 0.75
          ? Math.round(Math.random() * max * 10) / 10
          : Math.round((max * (1 + Math.random() * 0.3)) * 10) / 10;
      } else if (min != null) {
        value = Math.random() < 0.8
          ? Math.round((min + Math.random() * min * 0.5) * 10) / 10
          : Math.round((min * (0.5 + Math.random() * 0.4)) * 10) / 10;
      } else {
        value = Math.round(Math.random() * 100 * 10) / 10;
      }

      const isAnomaly =
        (min != null && value < min) || (max != null && value > max);

      const { data: result, error: ingestErr } = await supabase.rpc("scnms_ingest_reading", {
        p_device: dev.id,
        p_value: value,
        p_unit: meta?.unit ?? null,
      });

      if (ingestErr) {
        details.push({ device: dev.device_code, value, anomaly: !!isAnomaly, incident: `error: ${ingestErr.message}` });
        continue;
      }

      if (result?.anomaly) anomalies++;
      details.push({
        device: dev.device_code,
        value,
        anomaly: result?.anomaly ?? false,
        incident: result?.incident_id ?? undefined,
      });
    }

    return new Response(
      JSON.stringify({ processed: devices.length, anomalies, details }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
