package org.vaadin.addons.componentfactory.leaflet.layer.dwg;

import lombok.Getter;
import lombok.Setter;
import lombok.experimental.Accessors;

import java.awt.*;
import java.io.Serial;
import java.io.Serializable;

/**
 * Settings passed to the client side {@code dwg-layer.js#downloadPdf} function.
 */
@Getter
@Setter
@Accessors(chain = true)
public class PdfExportSettings implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    public PdfExportSettings(Color backgroundColor, ColorPolicy colorPolicy) {
        setBackgroundColor(backgroundColor);
        this.colorPolicy = colorPolicy.ordinal();
    }

    /**
     * Background color of the PDF as an ODA color (0xBBGGRR).
     */
    private Long backgroundColor;

    /**
     * Defines the color policy for the export.
     * @see ColorPolicy
     */
    private int colorPolicy;

    /**
     * Sets the background color of the PDF (the palette is adapted to it).
     */
    public void setBackgroundColor(Color color) {
        this.backgroundColor = DwgLayer.getColorValue(color);
    }

    /**
     * Enum representing the available color policies for the PDF Export.
     */
    public enum ColorPolicy {
        /**
         * No policy exports the colors as is.
         */
        kNoPolicy,

        /**
         * Mono exports using only white and black colors (works only with black background, which we also force client
         * side to avoid bad exports).
         */
        kMono,

        /**
         * Grayscale exports using only gray colors.
         */
        kGrayscale;
    }
}
