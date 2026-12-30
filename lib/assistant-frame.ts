/** Assistant, the one site that may open this app inside its own window (a full-screen frame). */
export const ASSISTANT_ORIGIN = "https://assistant.iamuir.com";

/**
 * Runs before first paint and marks <html> with `data-in-assistant` when the page's parent is exactly Assistant.
 * The mark drops the top safe-area inset (`--safe-top` in globals.css), which Assistant's own strip already pays, and
 * lets `AssistantReady` report. Opened on its own, or framed by anything else, the page is never marked. Browsers
 * without `ancestorOrigins` are judged by the referrer.
 */
export const ASSISTANT_FRAME_SCRIPT = `try{if(window.parent!==window){var a=location.ancestorOrigins;if((a?a[0]:new URL(document.referrer).origin)==="${ASSISTANT_ORIGIN}")document.documentElement.setAttribute("data-in-assistant","")}}catch(e){}`;
