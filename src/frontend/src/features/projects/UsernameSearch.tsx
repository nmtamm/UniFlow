import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryUsername } from '@/services/api/projects';

interface UsernameSearchProps {
    memberId: string;
    value: string;
    onChange: (username: string) => void;
    onValidChange: (isValid: boolean) => void;
    searchUsernames?: (query: string) => Promise<string[]>;
}

export function UsernameSearch({
    memberId,
    value,
    onChange,
    onValidChange,
    searchUsernames,
}: UsernameSearchProps) {
    const [debouncedUsername, setDebouncedUsername] = useState(value);
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const onValidChangeRef = useRef(onValidChange);

    // Debounce the search input.
    useEffect(() => {
        setDebouncedUsername(value.trim());
    }, [value]);

    // Search usernames independently for each participant.
    const usernameQuery = useQuery({
        queryKey: ['discord', 'username', memberId, debouncedUsername],
        queryFn: () => searchUsernames?.(debouncedUsername) ?? queryUsername(debouncedUsername),
        enabled: debouncedUsername.length >= 1 && isOpen,
    });

    const usernameOptions: string[] = Array.isArray(usernameQuery.data)
        ? usernameQuery.data
        : usernameQuery.data?.usernames ?? [];
    const isValidUsername = usernameOptions.some(username => username === value.trim());

    useEffect(() => {
        onValidChangeRef.current = onValidChange;
    }, [onValidChange]);

    useEffect(() => {
        // Returning from review remounts this field. Keep the parent's selection valid
        // until there is a result for the current input to check it against.
        if (usernameQuery.isSuccess && debouncedUsername === value.trim()) {
            onValidChangeRef.current(isValidUsername);
        }
    }, [debouncedUsername, isValidUsername, usernameQuery.isSuccess, value]);

    // Close dropdown when clicking outside.
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setIsOpen(false);
            }
        }

        document.addEventListener('mousedown', handleClickOutside);

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    function selectUsername(username: string) {
        onChange(username);
        onValidChange(true);
        setDebouncedUsername(username);
        setIsOpen(false);
    }

    return (
        <div
            className="username-search"
            ref={containerRef}
            style={{ width: '100%' }}
        >
            <input
                type="text"
                placeholder="Enter username"
                value={value}
                onFocus={() => setIsOpen(true)}
                onChange={(e) => {
                    onChange(e.target.value);
                    onValidChange(false);
                    setIsOpen(true);
                }}
            />

            {isOpen && value.trim().length >= 1 && (
                <div className="username-dropdown">
                    {usernameQuery.isFetching && (
                        <div className="username-dropdown-item text-muted">
                            Searching...
                        </div>
                    )}

                    {!usernameQuery.isFetching &&
                        usernameOptions.length === 0 &&
                        !usernameQuery.isError && (
                            <div className="username-dropdown-item text-muted">
                                No usernames found.
                            </div>
                        )}

                    {usernameQuery.isError && (
                        <div className="username-dropdown-item form-error">
                            Unable to search usernames.
                        </div>
                    )}

                    {!usernameQuery.isFetching &&
                        usernameOptions.map((username) => (
                            <button
                                key={username}
                                type="button"
                                className="username-dropdown-item"
                                onClick={() => selectUsername(username)}
                            >
                                {username}
                            </button>
                        ))}
                </div>
            )}
        </div>
    );
}
