package org.vaadin.addons.componentfactory.leaflet.layer.events;

import com.vaadin.flow.component.DomEvent;
import com.vaadin.flow.component.EventData;
import lombok.Getter;
import org.vaadin.addons.componentfactory.leaflet.LeafletMap;
import org.vaadin.addons.componentfactory.leaflet.layer.dwg.DwgLayer;
import org.vaadin.addons.componentfactory.leaflet.layer.events.types.DwgEventType;

/**
 * Fired when a {@link DwgLayer} has an error on the client side.
 */
@Getter
@DomEvent("leaflet-dwg_error")
public class DwgErrorEvent extends LeafletEvent {

    private final String message;

    public DwgErrorEvent(LeafletMap source, boolean fromClient,
            @EventData("event.detail.target.options.uuid") String layerId,
            @EventData("event.detail.message") String message) {
        super(source, fromClient, layerId, DwgEventType.dwg_error);
        this.message = message;
    }
}
