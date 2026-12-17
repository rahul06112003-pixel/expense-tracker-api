/**
 * Verified official Indian IPO registrar portals (HTTPS only).
 * Never constructs URLs containing PAN or unverified third-party domains.
 */
const VERIFIED_REGISTRARS = [
  {
    id: "mufg_intime",
    name: "MUFG Intime India (formerly Link Intime)",
    portalUrl: "https://in.mpms.mufg.com/Initial_Offer/public-issues.html",
    hosts: ["in.mpms.mufg.com", "linkintime.co.in", "www.linkintime.co.in"],
    keywords: ["mufg", "intime", "link intime", "linkintime"],
  },
  {
    id: "kfintech",
    name: "KFin Technologies (KFintech)",
    portalUrl: "https://ris.kfintech.com/ipostatus/",
    hosts: ["ris.kfintech.com", "kosmic.kfintech.com", "ipostatus.kfintech.com"],
    keywords: ["kfin", "kfintech", "karvy"],
  },
  {
    id: "integrated_registry",
    name: "Integrated Registry Management Services",
    portalUrl:
      "https://ipostatus.integratedregistry.in/RegistrarsToSTANew.aspx",
    hosts: [
      "ipostatus.integratedregistry.in",
      "www.integratedregistry.in",
      "integratedregistry.in",
    ],
    keywords: ["integrated"],
  },
  {
    id: "bigshare",
    name: "Bigshare Services",
    portalUrl: "https://ipo.bigshareonline.com/IPO_Status.html",
    hosts: ["ipo.bigshareonline.com", "www.bigshareonline.com"],
    keywords: ["bigshare"],
  },
  {
    id: "skyline",
    name: "Skyline Financial Services",
    portalUrl: "https://www.skylinerta.com/ipo.php",
    hosts: ["www.skylinerta.com", "skylinerta.com"],
    keywords: ["skyline"],
  },
  {
    id: "cameo",
    name: "Cameo Corporate Services",
    portalUrl: "https://ipo.cameoindia.com/",
    hosts: ["ipo.cameoindia.com", "www.cameoindia.com"],
    keywords: ["cameo"],
  },
  {
    id: "maheshwari",
    name: "Maheshwari Datamatics",
    portalUrl: "https://mdpl.in/form",
    hosts: ["mdpl.in", "www.mdpl.in"],
    keywords: ["maheshwari", "mdpl"],
  },
  {
    id: "purva",
    name: "Purva Sharegistry",
    portalUrl: "https://www.purvashare.com/investor-service/ipo-query",
    hosts: ["www.purvashare.com", "purvashare.com"],
    keywords: ["purva"],
  },
  {
    id: "mas_services",
    name: "MAS Services",
    portalUrl: "https://www.masserv.com/opt.asp",
    hosts: ["www.masserv.com", "masserv.com"],
    keywords: ["mas services", "masserv"],
  },
];

function isVerifiedRegistrarUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    const matched = VERIFIED_REGISTRARS.find((reg) =>
      reg.hosts.includes(hostname)
    );
    return matched ? { url: parsed.toString(), registrar: matched } : null;
  } catch {
    return null;
  }
}

function extractRegistrarText(registrarInfo) {
  if (!registrarInfo) return { name: "", candidateUrl: "" };
  if (typeof registrarInfo === "string") {
    return { name: registrarInfo.trim(), candidateUrl: "" };
  }
  if (typeof registrarInfo === "object") {
    const name = String(
      registrarInfo.name ||
        registrarInfo.registrar_name ||
        registrarInfo.company ||
        ""
    ).trim();
    const candidateUrl = String(
      registrarInfo.link ||
        registrarInfo.url ||
        registrarInfo.website ||
        registrarInfo.portal_url ||
        ""
    ).trim();
    return { name, candidateUrl };
  }
  return { name: "", candidateUrl: "" };
}

/**
 * Resolves a verified HTTPS registrar portal from the IPO's `registrar_info`.
 * Never returns unverified domains or embeds PAN in any URL.
 */
function resolveOfficialRegistrar(registrarInfo) {
  const { name, candidateUrl } = extractRegistrarText(registrarInfo);

  const verifiedFromUrl = isVerifiedRegistrarUrl(candidateUrl);
  if (verifiedFromUrl) {
    return {
      identified: true,
      name: name || verifiedFromUrl.registrar.name,
      portalUrl: verifiedFromUrl.url,
      verifiedDomain: true,
    };
  }

  const lowerName = name.toLowerCase();
  if (lowerName) {
    const matchedByName = VERIFIED_REGISTRARS.find((reg) =>
      reg.keywords.some((kw) => lowerName.includes(kw))
    );
    if (matchedByName) {
      return {
        identified: true,
        name: name || matchedByName.name,
        portalUrl: matchedByName.portalUrl,
        verifiedDomain: true,
      };
    }
  }

  return {
    identified: false,
    name: name || null,
    portalUrl: null,
    verifiedDomain: false,
    fallbackPortals: VERIFIED_REGISTRARS.slice(0, 4).map((reg) => ({
      id: reg.id,
      name: reg.name,
      portalUrl: reg.portalUrl,
    })),
  };
}

module.exports = {
  VERIFIED_REGISTRARS,
  isVerifiedRegistrarUrl,
  resolveOfficialRegistrar,
};
