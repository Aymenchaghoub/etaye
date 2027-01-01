# Étaye B offline

Open [index.html](site/index.html) in a browser. Use [consultation.html](site/consultation.html) for the approved interaction direction, including the corrected weight and the two readings of the same pressure. The other screens are review candidates.

The catalogue holds 40 screen families, 28 interaction families, 3 print families and 5 email families. Each HTML file groups related states under named templates. The state URL pattern is `site/states/S-09.html?state=claire&theme=clair`. Replace the theme with `sombre` for the dark proposal. Use the browser print dialog for the nine A4 variants. Ten sample journeys use synthetic records. No form is connected to a service.

Use [identity.css](site/css/identity.css) for the palette and typefaces. [consultation.css](site/css/consultation.css) and [consultation.js](site/consultation.js) define the reference interactions. [surfaces.css](site/css/surfaces.css) and [states.js](site/states.js) adapt the rest of the catalogue. Review the [scope and outstanding work](../../docs/design/README.md) before extending it.

After a deliberate change, run `node --test design/offline-reference/catalogue.test.cjs`, inspect affected states, regenerate the manifest with `python3 design/offline-reference/snapshot.py`, inspect its diff and run `python3 tools/validate_docs.py`. A matching digest verifies files only.
