"""Join the screened water register to bridge profiles (#1339), independently of deck heights.

water/bridges.json is the Codex 5c–7c ingest. Only take fields with an open basis. In particular,
Rickenbacker West has no publishable clearance, and neither an opening width nor a deck width
measures a pier column. Values here apply at the named passage only.
"""
from __future__ import annotations

import json
from pathlib import Path

_SOURCE = Path(__file__).resolve().parents[3] / "assets/miami/water/bridges.json"
_REGISTER = json.loads(_SOURCE.read_text(encoding="utf-8"))
_BY_NBI = {n: row for row in _REGISTER["bridges"] for n in row.get("nbi", [])}
_SIGNATURE = next(row for row in _REGISTER["bridges"] if row["id"] == "i-395-signature-bridge")


def opening(nbi: str, link_id: str) -> dict:
    """Return fresh, JSON-ready clearance, soffit and pier data for one physical crossing."""
    row = _SIGNATURE if link_id == "i-395" else _BY_NBI.get(nbi, {})
    piers = {"spacingM": None, "widthM": None, "basis": "unknown"}
    result = {
        "soffitNavd88": row.get("soffitNavd88"),
        "soffitBasis": row.get("soffitBasis", "unknown"),
        "navClearanceM": row.get("clearanceM"),
        "navClearanceBasis": row["basis"] if "clearanceM" in row else "unknown",
        "piers": piers,
    }
    if not row:
        return result
    result["openingSource"] = row["id"]
    if row is _SIGNATURE:
        # No marine passage. The 7c status check still has no finished structure id or soffit.
        signature = _REGISTER["signatureInventory"]
        result.update(navClearanceBasis="inapplicable", roadDesignMinimumM=dict(signature["designMinimumM"]),
                      roadClearanceM=signature["finishedClearanceM"], roadStatus=signature["status"])
        return result
    if "clearanceM" not in row:
        return result
    result.update(clearanceDatum=row["clearanceDatum"], clearanceScope=row["clearanceScope"],
                  clearanceConfidence=row["confidence"], localMhwNavd88=row["localMhwNavd88"],
                  horizontalClearanceM=row.get("horizontalM"), horizontalBasis=row.get("horizontalBasis", "unknown"))

    drawing = _REGISTER["venetianFixedSpans"]["bridges"].get(row["id"])
    if drawing:
        # Preserve the nonuniform layout. The scalar spacing is the middle bay (the two inner
        # bays on bridge 2 are equal). The drawing's low points are not navigation clearances.
        lengths = [span["lengthM"] for span in drawing["spans"]]
        piers.update(basis="drawing", spacingM=lengths[len(lengths) // 2], spacingScope="middle bay",
                     spanLengthsM=lengths, profileBasis=drawing["basis"], widthBasis="unknown")
    if nbi in ("874663", "874664"):
        # NOAA's charted 21 ft remains the MHW geometry control. FHWA's lower 19 ft figure
        # has no known restriction point or datum transfer, so never use it for the soffit.
        result.update(screeningClearanceM=row["screeningClearanceM"],
                      screeningBasis="FHWA BN02, full opening, reference plane unresolved")
    elif nbi == "874459":
        result["channelCentreClearanceM"] = row["alternateClearanceM"]
    elif nbi == "874474":
        result["drawNotice"] = "USCG D07 PN 02-26, 2026-02-06, existing closed span"
    return result
