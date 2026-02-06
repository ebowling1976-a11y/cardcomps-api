export default {
  async fetch(req) {

    const url = new URL(req.url);

    // -------------------
    // Health check
    // -------------------
    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" }
      });
    }

    if (req.method !== "POST") {
      return new Response("POST only", { status: 405 });
    }

    const body = await req.json();
    const query = body.query || "";
    const last_n = body.last_n || 3;

    // -------------------
    // Grade logic
    // RAW by default
    // -------------------

    const GRADERS = ["psa","bgs","sgc","cgc"];

    function detectGrade(q){
      q = q.toLowerCase();

      if(q.includes("raw") || q.includes("ungraded"))
        return {type:"raw"};

      const m = q.match(/\b(psa|bgs|sgc|cgc)\s*([0-9]+(\.[0-9])?)\b/);

      if(m)
        return {type:"graded", grader:m[1], grade:m[2]};

      return {type:"raw"}; // ⭐ default RAW
    }

    function isGraded(title){
      return GRADERS.some(g=>title.toLowerCase().includes(g));
    }

    function matchesGrade(title, rule){
      title = title.toLowerCase();

      if(rule.type==="raw")
        return !isGraded(title);

      if(rule.type==="graded")
        return title.includes(rule.grader) && title.includes(rule.grade);

      return true;
    }

    // -------------------
    // helpers
    // -------------------

    function parsePrice(t){
      const m = t.replace(/,/g,"").match(/([0-9]+(\.[0-9]{2})?)/);
      return m ? parseFloat(m[1]) : null;
    }

    function looksOffer(t){
      return /best offer|offer accepted|\bbo\b/i.test(t);
    }

    function summarize(prices){
      if(!prices.length)
        return {count:0, median:null, avg:null, fair_buy_90:null};

      const s = [...prices].sort((a,b)=>a-b);
      const mid = Math.floor(s.length/2);

      const median =
        s.length%2 ? s[mid] : (s[mid-1]+s[mid])/2;

      const avg =
        prices.reduce((a,b)=>a+b,0)/prices.length;

      return {
        count: prices.length,
        median: +median.toFixed(2),
        avg: +avg.toFixed(2),
        fair_buy_90: +(median*0.90).toFixed(2) // ⭐ dealer buy price
      };
    }

    function bucket(title){
      const m = title.toLowerCase().match(/\b(psa|bgs|sgc|cgc)\s*([0-9]+(\.[0-9])?)\b/);
      if(m) return `${m[1].toUpperCase()} ${m[2]}`;
      return "RAW";
    }

    // -------------------
    // Fetch eBay sold
    // -------------------

    const ebayURL =
      `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&LH_Sold=1&LH_Complete=1`;

    const res = await fetch(ebayURL,{
      headers:{ "user-agent":"Mozilla/5.0" }
    });

    const html = await res.text();

    const regex =
      /<li class="s-item[\s\S]*?<a[^>]*class="s-item__link"[^>]*href="([^"]+)"[\s\S]*?<h3[^>]*>(.*?)<\/h3>[\s\S]*?<span class="s-item__price">(.*?)<\/span>/g;

    const items = [];

    let m;
    while((m=regex.exec(html))!==null){
      items.push({
        url:m[1],
        title:m[2].replace(/<[^>]*>/g,""),
        price:parsePrice(m[3]),
        raw:m[0]
      });
    }

    // -------------------
    // Remove offers
    // -------------------

    let clean = items.filter(x=>!looksOffer(x.raw));

    // availability counts
    const availability={};
    clean.forEach(x=>{
      const b=bucket(x.title);
      availability[b]=(availability[b]||0)+1;
    });

    // grade filtering
    const rule = detectGrade(query);
    clean = clean.filter(x=>matchesGrade(x.title,rule));

    const most_recent = clean[0]||null;
    const last_sales = clean.slice(0,last_n);

    const prices = clean.map(x=>x.price).filter(Boolean);

    const trend = summarize(prices);

    return new Response(JSON.stringify({
      query,
      availability,
      most_recent,
      last_sales,
      trend,
      notes:[
        "RAW only by default",
        "Strict grade filtering",
        "Offer accepted excluded",
        "Fair buy = 90% of median"
      ]
    },null,2),{
      headers:{ "content-type":"application/json" }
    });

  }
};
