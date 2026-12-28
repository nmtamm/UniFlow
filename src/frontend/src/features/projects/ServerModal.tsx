import { useQuery } from '@tanstack/react-query';
import { useState, useEffect, useCallback } from 'react';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { discordServers, addDiscordBot, clearTempDiscordServers, checkProjectExistence } from '@/services/api/projects';
import type { Server } from '@/types';
import { useSession } from '@/hooks/useSession';

interface ServerModalProps {
    onClose: () => void;
    onSelect: (server: Server) => void;
}

async function addBot(selectedServerId: string) {
    try {
        const url = await addDiscordBot('discord', selectedServerId);
        if (url) {
            window.location.href = url;
        } else {
            console.error('Failed to get the bot invitation URL.');
        }
    }
    catch (error) {
        console.error('Error adding bot to Discord server:', error);
    }
}

export function ServerModal({
    onClose,
    onSelect
}: ServerModalProps) {
    const [selectedServer, setSelectedServer] = useState<Server | null>(null);
    const [showCloseConfirm, setShowCloseConfirm] = useState(false);
    const [isClearing, setIsClearing] = useState(false);
    const session = useSession();
    const user_id = session?.session?.member.id;
    const [projectExistence, setProjectExistence] = useState<boolean>(false);

    if (!user_id) {
        throw new Error('User ID is not available in session');
    }

    const serversQuery = useQuery({
        queryKey: ['discord', 'servers'],
        queryFn: () => discordServers(user_id),
    });

    const executeCloseAndClear = useCallback(async () => {
        if (isClearing) return;
        setIsClearing(true);
        try {
            if (!user_id) {
                throw new Error('User ID is not available in session');
            }
            await clearTempDiscordServers(user_id);
            setShowCloseConfirm(false);
            setSelectedServer(null);
            onClose();
        } finally {
            setIsClearing(false);
        }
    }, [isClearing, user_id, onClose]);

    function handleClose() {
        setShowCloseConfirm(true);
    }

    // Allow pressing Enter to confirm discarding progress when the warning modal is open
    useEffect(() => {
        if (!showCloseConfirm) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Enter') {
                event.preventDefault();
                executeCloseAndClear();
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showCloseConfirm, executeCloseAndClear]);

    // If selectedServer is not null, check if the project already exists for this server
    useEffect(() => {
        if (!selectedServer) {
            setProjectExistence(false);
            return;
        }

        let cancelled = false;

        async function checkExistence() {
            try {
                if (!user_id) {
                    throw new Error('User ID is not available in session');
                }
                const exists = await checkProjectExistence(
                    user_id,
                    selectedServer!.id
                );

                if (!cancelled && typeof exists === 'boolean') {
                    setProjectExistence(exists);
                }
            } catch (error) {
                console.error('Error checking project existence:', error);
            }
        }

        checkExistence();

        return () => {
            cancelled = true;
        };
    }, [selectedServer, user_id]);

    async function handleClickButton() {
        // Check if server already stored in database
        if (selectedServer) {
            sessionStorage.setItem('serverName', selectedServer.name ?? 'Unknown Server');
            sessionStorage.setItem('serverID', selectedServer.id);
            onSelect?.(selectedServer);
            addBot(selectedServer.id);
        }
    }

    return (
        <>
            <Modal
                open
                onClose={handleClose}
                icon="server"
                iconStyle="solid"
                title="Select a server/group"
                subtitle="Choose the server/group you want to connect to your project."
                maxWidth={560}
                footer={
                    <>
                        <Button onClick={handleClose}>Cancel</Button>
                        <Button
                            variant="dark"
                            disabled={!selectedServer || projectExistence}
                            onClick={handleClickButton}
                        >
                            Confirm selection →
                        </Button>
                    </>
                }
            >
                {serversQuery.isLoading && (
                    <div className="text-muted">Loading your Discord servers...</div>
                )}

                {serversQuery.error && (
                    <div className="form-error">
                        {serversQuery.error.message || 'Failed to retrieve Discord servers.'}
                    </div>
                )}

                {serversQuery.data && serversQuery.data.length === 0 && (
                    <div className="text-muted">
                        No Discord servers found. Make sure you have authorized the application.
                    </div>
                )}
                {projectExistence && (
                    <div className="form-error">
                        This project already exists for this Discord server. Contact your manager if you need to make changes.
                    </div>
                )}
                {serversQuery.data && serversQuery.data.length > 0 && (
                    <div className="stack-sm">
                        {serversQuery.data.map((server: Server) => (
                            <div
                                key={server.id}
                                className="participant-row"
                                onClick={() => setSelectedServer(server)}
                                style={{
                                    cursor: 'pointer',
                                    border: selectedServer?.id === server.id
                                        ? '2px solid var(--accent)'
                                        : '1px solid var(--border)',
                                    borderRadius: 8,
                                    padding: 12,
                                }}
                            >
                                <div className="row" style={{ gap: 10 }}>
                                    <div
                                        style={{
                                            width: 36,
                                            height: 36,
                                            borderRadius: 10,
                                            background: 'var(--surface-secondary)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                        }}
                                    >
                                        <span>🎮</span>
                                    </div>

                                    <strong>{server.name}</strong>
                                </div>

                                <span>
                                    {selectedServer?.id === server.id ? '✓' : '○'}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </Modal>

            {showCloseConfirm && (
                <Modal
                    open
                    onClose={() => !isClearing && setShowCloseConfirm(false)}
                    icon="alertTriangle"
                    iconStyle="solid"
                    title="Discard unsaved progress?"
                    subtitle="Your server selection will not be saved."
                    maxWidth={440}
                    footer={
                        <>
                            <Button
                                disabled={isClearing}
                                onClick={() => setShowCloseConfirm(false)}
                            >
                                Back to selection
                            </Button>
                            <Button
                                variant="dark"
                                disabled={isClearing}
                                onClick={executeCloseAndClear}
                            >
                                {isClearing ? 'Discarding...' : 'Discard & Exit (Enter)'}
                            </Button>
                        </>
                    }
                >
                    <p className="text-sm text-muted">
                        If you leave now, the temporary Discord connection data will be cleared and you will need to start over.
                    </p>
                </Modal>
            )}
        </>
    );
}