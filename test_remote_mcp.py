import asyncio
import os

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


async def main():
    token = os.environ.get("MCP_ACCESS_TOKEN")

    if not token:
        raise RuntimeError("MCP_ACCESS_TOKEN is not configured.")

    url = "https://toe-floppy-gnu-statutory.trycloudflare.com/mcp"

    headers = {
        "Authorization": f"Bearer {token}",
    }

    async with httpx2.AsyncClient(headers=headers) as http_client:
        async with streamable_http_client(
            url,
            http_client=http_client,
        ) as (read_stream, write_stream):
            async with ClientSession(
                read_stream,
                write_stream,
            ) as session:
                await session.initialize()

                print("\nConnected to Personal AI Companion MCP!")

                tools = await session.list_tools()

                print("\nAvailable tools:")
                for tool in tools.tools:
                    print("-", tool.name)

                print("\nTesting get_assistant_status...")

                result = await session.call_tool(
                    "get_assistant_status",
                    arguments={},
                )

                print("\nTool result:")
                for content in result.content:
                    if hasattr(content, "text"):
                        print(content.text)


if __name__ == "__main__":
    asyncio.run(main())
