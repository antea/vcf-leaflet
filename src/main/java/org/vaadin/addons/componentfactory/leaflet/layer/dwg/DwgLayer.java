package org.vaadin.addons.componentfactory.leaflet.layer.dwg;

import com.vaadin.flow.component.dependency.JsModule;
import lombok.Getter;
import lombok.NonNull;
import lombok.Setter;
import org.vaadin.addons.componentfactory.leaflet.annotations.LeafletArgument;
import org.vaadin.addons.componentfactory.leaflet.layer.Layer;
import org.vaadin.addons.componentfactory.leaflet.layer.dwg.PdfExportSettings.ColorPolicy;
import org.vaadin.addons.componentfactory.leaflet.layer.events.DwgErrorEvent;
import org.vaadin.addons.componentfactory.leaflet.layer.events.DwgLoadingEndEvent;
import org.vaadin.addons.componentfactory.leaflet.layer.events.DwgLoadingStartEvent;
import org.vaadin.addons.componentfactory.leaflet.layer.events.LeafletEventListener;
import org.vaadin.addons.componentfactory.leaflet.layer.events.types.DwgEventType;

import java.awt.*;

/**
 * Displays a DWG/DXF file using the ODA (Open Design Alliance) WebAssembly renderer.
 * Pan and zoom actions are driven by Leaflet.
 */
@Getter
@Setter
@JsModule("./dwg/dwg-layer.js")
public class DwgLayer extends Layer {

    private static final long serialVersionUID = 1L;

    @LeafletArgument(index = 0)
    private String url;

    @LeafletArgument(index = 1)
    private long backgroundColor = getColorValue(Color.BLACK);

    /**
     * Constructor that accepts the url of the drawing to show in the layer.
     * @param url of the drawing file.
     */
    public DwgLayer(String url) {
        super();
        this.url = url;
    }

    /**
     * Sets the url for the file to show in the layer.
     */
    public void setUrlAndLoadFile(String url) {
        this.url = url;
        executeJs("loadFileFromUrl", this.url);
    }

    /**
     * Sets the background color for the layer.
     */
    public void setBackgroundColor(Color color) {
        this.backgroundColor = getColorValue(color);
        executeJs("setBackgroundColor", this.backgroundColor);
    }

    /**
     * Triggers the download of the current drawing in the PDF format with white background.
     * @param filename name of the downloaded file.
     */
    public void downloadPdf(String filename) {
        downloadPdf(filename, Color.WHITE);
    }

    /**
     * Triggers the download of the current drawing in the PDF format with the given background color.
     * @param filename name of the downloaded file.
     * @param backgroundColor of the exported PDF.
     */
    public void downloadPdf(String filename, Color backgroundColor) {
        downloadPdf(filename, backgroundColor, ColorPolicy.kNoPolicy);
    }

    /**
     * Triggers the download of the current drawing in the PDF format with white background and the given grayscale
     * configuration.
     * @param filename name of the downloaded file.
     * @param colorPolicy indicates the palette to use for the export (full, mono, grayscale).
     */
    public void downloadPdf(String filename, ColorPolicy colorPolicy) {
        downloadPdf(filename, Color.WHITE, colorPolicy);
    }

    /**
     * Triggers the download of the current drawing in the PDF format using the given configurations.
     * @param filename name of the downloaded file.
     * @param backgroundColor of the exported PDF.
     * @param colorPolicy indicates the palette to use for the export (full, mono, grayscale).
     */
    public void downloadPdf(String filename, Color backgroundColor, ColorPolicy colorPolicy) {
        executeJs("downloadPdf", filename, new PdfExportSettings(backgroundColor, colorPolicy));
    }

    /**
     * Fired when the layer starts loading something (engine, drawing, background...), i.e. when the spinner appears.
     */
    public void onLoadingStart(LeafletEventListener<DwgLoadingStartEvent> listener) {
        on(DwgEventType.dwg_loading_start, listener);
    }

    /**
     * Fired when the layer finished loading everything, i.e. when the spinner disappears.
     */
    public void onLoadingEnd(LeafletEventListener<DwgLoadingEndEvent> listener) {
        on(DwgEventType.dwg_loading_end, listener);
    }

    /**
     * Fired any time there is an error on the client side of the layer.
     */
    public void onError(LeafletEventListener<DwgErrorEvent> listener) {
        on(DwgEventType.dwg_error, listener);
    }

    /**
     * Converts a {@link java.awt.Color} into an ODA color.
     */
    public static long getColorValue(@NonNull Color color) {
        int r = color.getRed();
        int g = color.getGreen();
        int b = color.getBlue();
        return (r & 0xff)
                | (g & 0xff) << 8
                | (b & 0xff) << 16;
    }
}
