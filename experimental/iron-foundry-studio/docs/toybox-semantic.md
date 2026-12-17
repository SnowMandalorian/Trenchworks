# Build roles

The Shelf can match a practical query such as `trench corner a1`:
the text “trench” still goes through Shelf search; “corner” requires a
build-role hint and “A1” requires all original oriented bounds to be within
the nominal 256 mm cube. Multiple role words are AND-ed. An asset may have
more than one role. Each hint exposes its matched phrase and source: owner
tags, catalog title/tags, or filename. Missing roles are not negative facts.

Roles describe how a model may be useful: straight run, corner, junction,
end cap, transition, entrance, vertical access, obstacle, cover, focal point,
or crossing. Variant phrases suggest damaged/intact, handedness, supported
or unsupported, and explicitly labeled corner angles. These are suggestions,
not confirmation of pose, repair, printability or a verified counterpart.
Existing Shelf catalog/shape relations can suggest neighbors independently.
Connector compatibility stays unverified. Original mesh dimensions are
measured oriented extents; STL units are assumed to be millimeters, not encoded
in the format. Positive envelope fit does not account for brim, support,
printer exclusions or alternative orientations.

Validation: three focused tests passed. On the private 30-model Battlefield
Foundry pilot, filenames and original bounds alone yielded 12 items with
role hints (eight distinct roles), three variant hints and 29 items inside
nominal A1 bounds. These are coverage measurements, not accuracy or hardware
qualification. None of the private rows or assets were included or uploaded.
