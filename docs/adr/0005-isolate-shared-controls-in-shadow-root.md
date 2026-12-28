# Isolate shared UI controls in a shadow root over the page

Every shared browser control mounts inside an `openScreen` shadow root that lets clicks pass through except on `.takes-hands` elements and manages shortcuts centrally. This prevents game styles and keyboard listeners from colliding with shared controls, at the cost of styling only through CSS custom properties and allowing `style-src data:` in Vite content security policies.
