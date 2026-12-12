"""A toolkit for drawing circuit boards from photographs of them.

A board's config (scripts/boards/<board>.json, described in
scripts/boards/README.md) holds facts about one photograph: where the board
is in it, what is not board, the places of the parts the drawing draws, the
printed labels, and what was measured by hand. The tracer adds what it finds
by colour (copper, pads, the printing's graphics) and fits the labels to the
printing, and writes it all, in the photograph's own pixels, as a TypeScript
module (web/src/views/traced/<board>.ts) that the web app scales onto its
drawing. Nothing in here knows which board it is tracing.

    config   loading and checking a config, and the default thresholds
    photo    reading a photograph, set square as its config says
    start    starting a new board's config from its photograph
    masks    what the photograph shows where: board, copper, solder, ink
    skeleton thinning a mask and walking its centrelines
    copper   pours and tracks
    pads     solder pads and vias
    silk     the printing's graphics, as lines, circles and arcs
    font     our single-stroke font, shared with the web app
    words    finding the printed words
    labels   fitting confirmed labels to the printing
    emit     writing the generated module
    trace    the whole trace, and its command line
    scores   each board's accepted review scores
"""
