package org.vaadin.addons.componentfactory.leaflet.layer.events.types;

/**
 * Enum describing the event types of the {@link org.vaadin.addons.componentfactory.leaflet.layer.dwg.DwgLayer}.
 */
public enum DwgEventType implements LeafletEventType {
    /**
     * Fired when the layer starts loading something (engine, drawing, background...), i.e. when the spinner appears.
     */
    dwg_loading_start,

    /**
     * Fired when the layer finished loading everything, i.e. when the spinner disappears.
     */
    dwg_loading_end,

    /**
     * Fired any time there is an error on the client side of the layer.
     */
    dwg_error;

    @Override
    public String getLeafletEvent() {
        return name();
    }
}