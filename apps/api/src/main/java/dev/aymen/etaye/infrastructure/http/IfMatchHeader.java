package dev.aymen.etaye.infrastructure.http;

import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.error.PreconditionRequiredException;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class IfMatchHeader {

    private static final Pattern STRONG_VERSION = Pattern.compile("\"(\\d{1,18})\"");

    private IfMatchHeader() {}

    /** The contract's If-Match is one quoted numeric version: weak, unquoted and list forms are malformed. */
    public static long parse(String header) {
        if (header == null || header.isBlank()) {
            throw new PreconditionRequiredException("If-Match header is required");
        }
        Matcher matcher = STRONG_VERSION.matcher(header.strip());
        if (!matcher.matches()) {
            throw new InvalidParameterException("If-Match must hold one quoted version");
        }
        try {
            return Long.parseLong(matcher.group(1));
        } catch (NumberFormatException tooLarge) {
            throw new InvalidParameterException("If-Match must hold one quoted version");
        }
    }
}
