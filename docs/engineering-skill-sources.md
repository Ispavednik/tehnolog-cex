# Engineering skill v2 — reference notes

The English Slesar PRO skill is an original application-specific instruction, not an embedded third-party CAD engine. It is enforced as the default instruction for project mode; user preferences remain supplemental. The current application tool registry and local validators remain authoritative.

References reviewed:
- [AgentCAD](https://github.com/jdilla1277/agentcad) and [AgentCAD skill](https://github.com/jdilla1277/agentcad-skill): staged inspection, specification, construction, verification and delivery; correction based on actual local results.
- [FreeCAD SheetMetal](https://github.com/shaise/FreeCAD_SheetMetal): distinction between bend allowance, neutral layer and outside dimensions; material and bend-specific parameter considerations.
- [FreeCAD documentation — SheetMetal](https://github.com/FreeCAD/FreeCAD-documentation/blob/main/wiki/SheetMetal_Workbench.md): topology and unfolding limitations.
- [eDOCr3](https://github.com/khoapmd/eDOCr3): engineering drawing OCR and dimension/tolerance extraction as separate tasks.

No third-party code, prompts, CLI, MCP server or OCR runtime is bundled by this change. The app still uses its own supported geometry and tool registry. The English policy does not itself add missing CAD capabilities or guarantee correct visual recognition by the chosen AI model.
